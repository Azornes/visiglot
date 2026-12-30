import React, { useState } from 'react';
import { Loader2, Mic, Play, Save, Sparkles, Square } from 'lucide-react';
import { api } from '../../../api/tauri';
import { useTranslation } from '../../../i18n';
import { logger } from '../../../services/logger';
import { Modal, Switch } from '../../../shared-ui';
import { ACCENT_PRESETS, STYLE_PRESETS } from '../../../utils/dubbingSettings';
import {
  REFERENCE_AUDIO_DIALOG_FILTERS,
  useReferenceAudioSample,
} from '../../../hooks/useReferenceAudioSample';
import { ManagedPathInput } from '../../common/ManagedPathInput';
import type { SpeechSettings, VoiceProfile } from '../../../types';

interface VoiceProfileEditorModalProps {
  profile: VoiceProfile;
  speechSettings?: SpeechSettings;
  targetLanguage?: string;
  onSave: (profile: VoiceProfile) => void;
  onClose: () => void;
}

export const VoiceProfileEditorModal: React.FC<VoiceProfileEditorModalProps> = ({
  profile,
  speechSettings,
  targetLanguage,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<VoiceProfile>({
    ...profile,
    accent: profile.accent ?? '',
    notes: profile.notes ?? '',
    consent_holder: profile.consent_holder ?? '',
    consent_granted_at: profile.consent_granted_at ?? '',
    consent_notes: profile.consent_notes ?? '',
    is_ai_generated: Boolean(profile.is_ai_generated),
    lora_path: profile.lora_path ?? '',
    lora_scale: profile.lora_scale ?? 1.0,
  });
  const {
    isPlaying: isPlayingRef,
    isTranscribing: isTranscribingRef,
    asrError,
    stopPreview,
    handleTogglePlay: handleTogglePlayRef,
    handleTranscribe: handleTranscribeReference,
  } = useReferenceAudioSample({
    audioPath: draft.reference_audio_path,
    speechSettings,
    targetLanguage,
    onSelectPath: (path) => setDraft((prev) => ({ ...prev, reference_audio_path: path })),
    onTranscribed: (text) => setDraft((prev) => ({ ...prev, reference_text: text })),
    onBrowseError: (err) => logger.warn('VoiceProfileEditor', 'Reference audio picker failed', err),
    onPlayError: (err) => logger.warn('VoiceProfileEditor', 'Failed playing reference sample', err),
    emptyAsrMessage: t('settings.ttsAsrEmptyResult'),
  });

  const [enhancingMode, setEnhancingMode] = useState<'denoise' | 'superres' | null>(null);
  const [enhanceMsg, setEnhanceMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleEnhanceReference = async (mode: 'denoise' | 'superres') => {
    const src = draft.reference_audio_path.trim();
    if (!src || enhancingMode) return;
    stopPreview();
    setEnhancingMode(mode);
    setEnhanceMsg(null);
    try {
      const res = await api.enhanceAudioWithMossformer2(src, mode);
      setDraft((prev) => ({ ...prev, reference_audio_path: res.outputPath }));
      setEnhanceMsg({
        kind: 'ok',
        text: t('settings.ttsEnhanceSampleDone', {
          model: res.modelId,
          defaultValue: 'Enhanced reference audio with {{model}}.',
        }),
      });
    } catch (err) {
      logger.warn('VoiceProfileEditor', `MossFormer2 ${mode} failed`, err);
      setEnhanceMsg({ kind: 'err', text: String(err) });
    } finally {
      setEnhancingMode(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    stopPreview();
    onSave({ ...draft, name: draft.name.trim() });
  };

  return (
    <Modal
      isOpen={true}
      onClose={() => {
        stopPreview();
        onClose();
      }}
      title={t('settings.ttsVoiceProfileEditorTitle')}
      maxWidth="620px"
      bodyClassName="text-xs"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary">
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            form="voice-profile-editor-form"
            disabled={!draft.name.trim()}
            className="btn-primary disabled:opacity-50"
          >
            <Save size={13} />
            <span>{t('common.save')}</span>
          </button>
        </>
      }
    >
      <form id="voice-profile-editor-form" onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsVoiceProfileNameLabel')}
            </span>
            <input
              type="text"
              required
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder={t('settings.ttsVoiceProfileNamePlaceholder')}
              className="form-input text-xs w-full"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsVoiceProfileProviderLabel')}
            </span>
            <select
              value={draft.provider || 'audiocpp'}
              onChange={(e) => setDraft({ ...draft, provider: e.target.value })}
              className="form-select text-xs w-full bg-[var(--control-bg)] border border-[var(--border)] rounded-md px-2 py-1.5"
            >
              <option value="audiocpp">Drama 3 · audio.cpp</option>
              <option value="fish-speech">Fish Speech S2 Pro</option>
              <option value="voxcpm">VoxCPM 2</option>
              <option value="dots-tts">dots.tts</option>
              <option value="gemini-tts">Gemini TTS API</option>
              <option value="piper_tts">Piper TTS</option>
              <option value="openai_tts">OpenAI TTS</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsVoiceProfileBaseVoiceLabel')}
            </span>
            <input
              type="text"
              value={draft.voice_name}
              onChange={(e) => setDraft({ ...draft, voice_name: e.target.value })}
              placeholder="Kore / Zephyr / default"
              className="form-input text-xs w-full"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsVoiceProfileModelLabel')}
            </span>
            <input
              type="text"
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              placeholder="drama-3 / fishaudio/s2-pro"
              className="form-input text-xs w-full"
            />
          </label>
        </div>

        <div className="block space-y-1">
          <span className="text-[11px] font-semibold text-[var(--fg-heading)] block">
            {t('settings.ttsReferenceAudioLabel')}
          </span>
          <ManagedPathInput
            category="voices"
            value={draft.reference_audio_path}
            onChange={(path) => setDraft((prev) => ({ ...prev, reference_audio_path: path }))}
            filters={REFERENCE_AUDIO_DIALOG_FILTERS}
            dialogTitle={t('settings.ttsReferenceAudioLabel')}
            placeholder="voices/sample.wav"
            extraActions={
              <button
                type="button"
                disabled={!draft.reference_audio_path.trim()}
                onClick={handleTogglePlayRef}
                className="btn-secondary !py-1.5 !px-2.5 text-xs shrink-0 disabled:opacity-45"
                title={t('settings.ttsPlayReferenceSample')}
              >
                {isPlayingRef ? <Square size={12} /> : <Play size={12} />}
              </button>
            }
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              data-testid="voice-profile-denoise-btn"
              disabled={!draft.reference_audio_path.trim() || enhancingMode !== null}
              onClick={() => void handleEnhanceReference('denoise')}
              className="btn-secondary !py-0.5 !px-2 text-[10.5px] disabled:opacity-45"
              title={t('settings.ttsDenoiseSampleHint', {
                defaultValue: 'Denoise reference clip using MossFormer2 SE 48 kHz (audio.cpp)',
              })}
            >
              {enhancingMode === 'denoise' ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <Sparkles size={11} className="text-[var(--accent)]" />
              )}
              <span>{t('settings.ttsDenoiseSampleBtn', { defaultValue: 'Denoise 48 kHz' })}</span>
            </button>
            <button
              type="button"
              data-testid="voice-profile-superres-btn"
              disabled={!draft.reference_audio_path.trim() || enhancingMode !== null}
              onClick={() => void handleEnhanceReference('superres')}
              className="btn-secondary !py-0.5 !px-2 text-[10.5px] disabled:opacity-45"
              title={t('settings.ttsSuperResSampleHint', {
                defaultValue: 'Restore high frequencies using MossFormer2 SR 48 kHz (audio.cpp)',
              })}
            >
              {enhancingMode === 'superres' ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <Sparkles size={11} className="text-[var(--accent)]" />
              )}
              <span>{t('settings.ttsSuperResSampleBtn', { defaultValue: 'Super-Res 48 kHz' })}</span>
            </button>
            {enhanceMsg && (
              <span
                className={`text-[10.5px] ${
                  enhanceMsg.kind === 'ok' ? 'text-[var(--c-working)]' : 'text-[var(--c-errored)]'
                }`}
              >
                {enhanceMsg.text}
              </span>
            )}
          </div>
        </div>

        <div className="block space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsReferenceTextLabel')}
            </span>
            {speechSettings && (
              <button
                type="button"
                disabled={!draft.reference_audio_path.trim() || isTranscribingRef}
                onClick={handleTranscribeReference}
                className="btn-secondary !py-0.5 !px-2 text-[10.5px] disabled:opacity-45"
              >
                {isTranscribingRef ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Mic size={11} className="text-[var(--accent)]" />
                )}
                <span>{t('settings.ttsTranscribeReferenceBtn')}</span>
              </button>
            )}
          </div>
          <textarea
            rows={2}
            value={draft.reference_text}
            onChange={(e) => setDraft({ ...draft, reference_text: e.target.value })}
            placeholder={t('settings.ttsReferenceTextPlaceholder')}
            className="form-input text-xs w-full"
          />
          {asrError && <div className="text-[10.5px] text-[var(--c-errored)]">{asrError}</div>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsStylePromptLabel')}
            </span>
            <input
              type="text"
              list="voice-style-presets"
              value={draft.style_prompt}
              onChange={(e) => setDraft({ ...draft, style_prompt: e.target.value })}
              placeholder={t('settings.ttsStylePromptPlaceholder')}
              className="form-input text-xs w-full"
            />
            <datalist id="voice-style-presets">
              {STYLE_PRESETS.map((p) => (
                <option key={p.value} value={p.value} />
              ))}
            </datalist>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsVoiceProfileAccentLabel')}
            </span>
            <input
              type="text"
              list="voice-accent-presets"
              value={draft.accent ?? ''}
              onChange={(e) => setDraft({ ...draft, accent: e.target.value })}
              placeholder="Polish / neutral English"
              className="form-input text-xs w-full"
            />
            <datalist id="voice-accent-presets">
              {ACCENT_PRESETS.map((p) => (
                <option key={p.value} value={p.value} />
              ))}
            </datalist>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/50">
          <div className="sm:col-span-2 space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.profileLoraPathLabel')}
            </span>
            <ManagedPathInput
              category="model"
              value={draft.lora_path ?? ''}
              onChange={(nextPath) => setDraft({ ...draft, lora_path: nextPath })}
              placeholder={t('voiceTraining.profileLoraPathPlaceholder')}
              dialogTitle={t('voiceTraining.profileLoraDialogTitle')}
              filters={[{ name: 'LoRA Adapter', extensions: ['safetensors', 'pt', 'pth', 'bin', 'ckpt'] }]}
            />
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.profileLoraScaleLabel')}
            </span>
            <input
              type="number"
              min={0.1}
              max={1.5}
              step={0.05}
              value={draft.lora_scale ?? 1.0}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  lora_scale: Math.min(1.5, Math.max(0.1, Number(e.target.value) || 1.0)),
                })
              }
              className="form-input text-xs w-full font-mono"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--fg-dim)]">{t('settings.ttsSpeedLabel')}</span>
            <input
              type="number"
              min={0.5}
              max={2.0}
              step={0.05}
              value={draft.speed ?? 1.0}
              onChange={(e) => setDraft({ ...draft, speed: Number(e.target.value) || 1.0 })}
              className="form-input text-xs w-full font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--fg-dim)]">Temperature</span>
            <input
              type="number"
              min={0}
              max={2}
              step={0.05}
              value={draft.temperature ?? 0.8}
              onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) || 0.8 })}
              className="form-input text-xs w-full font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--fg-dim)]">Seed</span>
            <input
              type="number"
              min={0}
              step={1}
              value={draft.seed ?? ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  seed: e.target.value.trim() ? Number(e.target.value) : null,
                })
              }
              placeholder="auto"
              className="form-input text-xs w-full font-mono"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
            {t('settings.ttsVoiceProfileNotesLabel')}
          </span>
          <textarea
            rows={2}
            value={draft.notes ?? ''}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            placeholder={t('settings.ttsVoiceProfileNotesPlaceholder')}
            className="form-input text-xs w-full"
          />
        </label>

        {/* Voice Consent & Provenance Metadata */}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
              {t('settings.ttsVoiceConsentSection', {
                defaultValue: 'Voice Consent & Provenance',
              })}
            </span>
            <label className="flex items-center gap-2 text-[11px] text-[var(--fg-dim)]">
              <span>
                {t('settings.ttsVoiceIsAiGenerated', {
                  defaultValue: 'Synthetic / AI voice',
                })}
              </span>
              <Switch
                checked={Boolean(draft.is_ai_generated)}
                onChange={(checked) => setDraft({ ...draft, is_ai_generated: checked })}
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[10.5px] text-[var(--fg-dim)]">
                {t('settings.ttsVoiceConsentHolder', {
                  defaultValue: 'Voice owner / rights holder',
                })}
              </span>
              <input
                type="text"
                value={draft.consent_holder ?? ''}
                onChange={(e) => setDraft({ ...draft, consent_holder: e.target.value })}
                placeholder={t('settings.ttsVoiceConsentHolderPlaceholder', {
                  defaultValue: 'e.g. Jan Kowalski (written release)',
                })}
                className="form-input text-xs w-full"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10.5px] text-[var(--fg-dim)]">
                {t('settings.ttsVoiceConsentDate', {
                  defaultValue: 'Consent date',
                })}
              </span>
              <input
                type="date"
                value={draft.consent_granted_at ?? ''}
                onChange={(e) => setDraft({ ...draft, consent_granted_at: e.target.value })}
                className="form-input text-xs w-full"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('settings.ttsVoiceConsentNotes', {
                defaultValue: 'Usage scope / license notes',
              })}
            </span>
            <input
              type="text"
              value={draft.consent_notes ?? ''}
              onChange={(e) => setDraft({ ...draft, consent_notes: e.target.value })}
              placeholder={t('settings.ttsVoiceConsentNotesPlaceholder', {
                defaultValue: 'e.g. Internal demo only / commercial audiobook clearance',
              })}
              className="form-input text-xs w-full"
            />
          </label>
        </div>
      </form>
    </Modal>
  );
};
