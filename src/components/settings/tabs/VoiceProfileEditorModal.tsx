import React, { useState } from 'react';
import { FolderOpen, Loader2, Mic, Play, Save, Square } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { useTranslation } from '../../../i18n';
import { api } from '../../../api/tauri';
import { logger } from '../../../services/logger';
import { Modal } from '../../../shared-ui';
import { ACCENT_PRESETS, STYLE_PRESETS } from '../../../utils/dubbingSettings';
import { transcribeReferenceAudioSample } from '../../../utils/referenceSampleAsr';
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
  });
  const [isPlayingRef, setIsPlayingRef] = useState(false);
  const [isTranscribingRef, setIsTranscribingRef] = useState(false);
  const [asrError, setAsrError] = useState('');
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlayingRef(false);
  };

  React.useEffect(() => () => stopPreview(), []);

  const handleBrowseReference = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }],
      });
      if (typeof selected === 'string' && selected.trim()) {
        setDraft((prev) => ({ ...prev, reference_audio_path: selected.trim() }));
      }
    } catch (err) {
      logger.warn('VoiceProfileEditor', 'Reference audio picker failed', err);
    }
  };

  const handleTogglePlayRef = async () => {
    if (isPlayingRef) {
      stopPreview();
      return;
    }
    if (!draft.reference_audio_path.trim()) return;
    try {
      const dataUrl = await api.readDubbingAudioDataUrl(draft.reference_audio_path.trim());
      const audio = new Audio(dataUrl);
      audioRef.current = audio;
      setIsPlayingRef(true);
      audio.onended = () => setIsPlayingRef(false);
      audio.onerror = () => setIsPlayingRef(false);
      await audio.play();
    } catch (err) {
      logger.warn('VoiceProfileEditor', 'Failed playing reference sample', err);
      setIsPlayingRef(false);
    }
  };

  const handleTranscribeReference = async () => {
    if (!draft.reference_audio_path.trim() || !speechSettings) return;
    setIsTranscribingRef(true);
    setAsrError('');
    try {
      const text = await transcribeReferenceAudioSample(
        draft.reference_audio_path,
        speechSettings,
        targetLanguage
      );
      if (text) setDraft((prev) => ({ ...prev, reference_text: text }));
    } catch (err) {
      setAsrError(String(err));
    } finally {
      setIsTranscribingRef(false);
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

        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
            {t('settings.ttsReferenceAudioLabel')}
          </span>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft.reference_audio_path}
              onChange={(e) => setDraft({ ...draft, reference_audio_path: e.target.value })}
              placeholder="voices/sample.wav"
              className="form-input text-xs flex-1 font-mono"
            />
            <button
              type="button"
              onClick={handleBrowseReference}
              className="btn-secondary !py-1.5 !px-2.5 text-xs shrink-0"
              title={t('subtitles.browse')}
            >
              <FolderOpen size={13} />
            </button>
            <button
              type="button"
              disabled={!draft.reference_audio_path.trim()}
              onClick={handleTogglePlayRef}
              className="btn-secondary !py-1.5 !px-2.5 text-xs shrink-0 disabled:opacity-45"
              title={t('settings.ttsPlayReferenceSample')}
            >
              {isPlayingRef ? <Square size={12} /> : <Play size={12} />}
            </button>
          </div>
        </label>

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
      </form>
    </Modal>
  );
};
