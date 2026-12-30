import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Database,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import { api } from '../../../api/tauri';
import { useTranslation } from '../../../i18n';
import { logger } from '../../../services/logger';
import { Modal, PathInput, ProgressBar, Switch } from '../../../shared-ui';
import { ManagedPathInput } from '../../common/ManagedPathInput';
import type {
  VoiceProfile,
  VoiceTrainingConfig,
  VoiceTrainingDatasetReport,
  VoiceTrainingEnvStatus,
  VoiceTrainingPreset,
  VoiceTrainingStatus,
} from '../../../types';

interface VoiceTrainingModalProps {
  onClose: () => void;
  onProfileActivated: (profile: VoiceProfile) => void;
}

type WizardTab = 'dataset' | 'train' | 'activate';

export const VoiceTrainingModal: React.FC<VoiceTrainingModalProps> = ({
  onClose,
  onProfileActivated,
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<WizardTab>('dataset');
  const [envStatus, setEnvStatus] = useState<VoiceTrainingEnvStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Step 1: Dataset Builder state
  const [inputDir, setInputDir] = useState('');
  const [datasetDir, setDatasetDir] = useState('');
  const [referenceAudioPath, setReferenceAudioPath] = useState('');
  const [runMeSeparation, setRunMeSeparation] = useState(true);
  const [runDenoiseLowSnr, setRunDenoiseLowSnr] = useState(false);
  const [runSpeakerFilter, setRunSpeakerFilter] = useState(true);
  const [speakerThreshold, setSpeakerThreshold] = useState(0.6);
  const [minClipSec, setMinClipSec] = useState(3.0);
  const [maxClipSec, setMaxClipSec] = useState(15.0);
  const [datasetReport, setDatasetReport] = useState<VoiceTrainingDatasetReport | null>(null);

  // Step 2: Training state
  const [runName, setRunName] = useState('character_voice');
  const [outputDir, setOutputDir] = useState('');
  const [preset, setPreset] = useState<VoiceTrainingPreset>('balanced');
  const [epochs, setEpochs] = useState(2);
  const [loraRank, setLoraRank] = useState(32);
  const [loraScale, setLoraScale] = useState(1.0);
  const [voiceRightsConfirmed, setVoiceRightsConfirmed] = useState(false);
  const [yamlPreview, setYamlPreview] = useState<string | null>(null);
  const [trainStatus, setTrainStatus] = useState<VoiceTrainingStatus>({
    state: 'idle',
    logTail: [],
  });

  // Step 3: Activate Profile state
  const [profileName, setProfileName] = useState('');
  const [loraPath, setLoraPath] = useState('');
  const [activateScale, setActivateScale] = useState(0.75);

  useEffect(() => {
    void api
      .voiceTrainingGetEnvStatus()
      .then(setEnvStatus)
      .catch((err) => logger.warn('VoiceTraining', 'Failed checking env status', err));
    void api
      .voiceTrainingGetStatus()
      .then(setTrainStatus)
      .catch((err) => logger.warn('VoiceTraining', 'Failed checking training status', err));
  }, []);

  useEffect(() => {
    if (trainStatus.state !== 'running' && trainStatus.state !== 'preparing') return;
    const id = window.setInterval(() => {
      void api
        .voiceTrainingGetStatus()
        .then(setTrainStatus)
        .catch(() => {});
    }, 1500);
    return () => window.clearInterval(id);
  }, [trainStatus.state]);

  const buildTrainingConfig = (): VoiceTrainingConfig => ({
    runName: runName.trim() || 'character_voice',
    datasetDir: datasetDir.trim(),
    outputDir: outputDir.trim(),
    preset,
    epochs,
    learningRate: 1e-4,
    loraRank: preset === 'expressive' ? 64 : loraRank,
    loraAlpha: preset === 'expressive' ? 64 : loraRank,
    batchSize: preset === 'low_vram' ? 1 : 2,
    gradAccumSteps: preset === 'low_vram' ? 16 : 8,
    validInterval: 250,
    saveInterval: 250,
    defaultLoraScale: loraScale,
    voiceRightsConfirmed,
  });

  const handlePrepareDataset = async () => {
    if (!inputDir.trim() || !datasetDir.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const report = await api.voiceTrainingPrepareDataset({
        inputDir: inputDir.trim(),
        outputDir: datasetDir.trim(),
        referenceAudioPath: referenceAudioPath.trim() || null,
        targetModel: 'voxcpm2',
        runMeSeparation,
        runDenoiseLowSnr,
        runSpeakerFilter,
        speakerSimilarityThreshold: speakerThreshold,
        minClipSec,
        maxClipSec,
        paddingMs: 250,
        valRatio: 0.05,
        language: 'pl',
        asrModel: 'qwen3-asr',
        speakerModel: 'redimnet2-plus-lmft',
        stripBracketTags: false,
      });
      setDatasetReport(report);
      setInfoMsg(
        t('voiceTraining.datasetReady', {
          clips: report.keptClips,
          minutes: (report.totalDurationSec / 60).toFixed(1),
        })
      );
      if (!outputDir.trim()) {
        setOutputDir(`${datasetDir.trim()}\\lora_out`);
      }
      if (!profileName.trim()) {
        setProfileName(runName.trim());
      }
    } catch (err) {
      logger.error('VoiceTraining', 'Dataset preparation failed', err);
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewYaml = async () => {
    setErrorMsg(null);
    try {
      const yaml = await api.voiceTrainingBuildVoxcpmYaml(buildTrainingConfig());
      setYamlPreview(yaml);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleStartTraining = async () => {
    if (!datasetDir.trim() || !outputDir.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const status = await api.voiceTrainingStart(buildTrainingConfig());
      setTrainStatus(status);
      setInfoMsg(t('voiceTraining.trainingStarted'));
    } catch (err) {
      logger.error('VoiceTraining', 'Training start failed', err);
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStopTraining = async () => {
    try {
      await api.voiceTrainingStop();
      const status = await api.voiceTrainingGetStatus();
      setTrainStatus(status);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleActivateProfile = async () => {
    if (!profileName.trim() || !loraPath.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const profile = await api.voiceTrainingActivateProfile({
        name: profileName.trim(),
        loraPath: loraPath.trim(),
        loraScale: activateScale,
        model: 'openbmb/VoxCPM2',
        referenceAudioPath: referenceAudioPath.trim() || null,
      });
      onProfileActivated(profile);
      setInfoMsg(t('voiceTraining.profileActivated', { name: profile.name }));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const progressPct =
    trainStatus.step && trainStatus.totalSteps && trainStatus.totalSteps > 0
      ? Math.min(100, Math.round((trainStatus.step / trainStatus.totalSteps) * 100))
      : 0;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={t('voiceTraining.title')}
      maxWidth="720px"
      bodyClassName="text-xs space-y-3"
      footer={
        <button type="button" onClick={onClose} className="btn-secondary">
          {t('common.close')}
        </button>
      }
    >
      {/* Tab switcher */}
      <div className="flex items-center gap-1.5 border-b border-[var(--border)] pb-2">
        {(
          [
            { id: 'dataset', icon: Database, label: t('voiceTraining.tabDataset') },
            { id: 'train', icon: Cpu, label: t('voiceTraining.tabTrain') },
            { id: 'activate', icon: ShieldCheck, label: t('voiceTraining.tabActivate') },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg,white)]'
                  : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
            >
              <Icon size={13} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="px-3 py-2 rounded-md border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[var(--c-errored)]">
          {errorMsg}
        </div>
      )}
      {infoMsg && (
        <div className="px-3 py-2 rounded-md border border-[var(--c-working)]/40 bg-[var(--c-working)]/10 text-[var(--c-working)]">
          {infoMsg}
        </div>
      )}

      {tab === 'dataset' && (
        <div className="space-y-3">
          <p className="text-[var(--fg-dim)]">{t('voiceTraining.datasetDesc')}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.inputDirLabel')}
              </span>
              <PathInput
                mode="directory"
                value={inputDir}
                onChange={setInputDir}
                placeholder="C:\audio\character_raw"
                dialogTitle={t('voiceTraining.inputDirLabel')}
              />
            </div>
            <div className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.outputDirLabel')}
              </span>
              <PathInput
                mode="directory"
                value={datasetDir}
                onChange={setDatasetDir}
                placeholder="C:\audio\character_dataset"
                dialogTitle={t('voiceTraining.outputDirLabel')}
              />
            </div>
          </div>

          <div className="space-y-1">
            <span className="font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.referenceAudioLabel')}
            </span>
            <ManagedPathInput
              category="voices"
              value={referenceAudioPath}
              onChange={setReferenceAudioPath}
              placeholder={t('voiceTraining.referenceAudioPlaceholder')}
              dialogTitle={t('voiceTraining.referenceAudioLabel')}
              filters={[{ name: 'Audio', extensions: ['wav', 'flac', 'mp3', 'ogg'] }]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40">
            <label className="flex items-center justify-between gap-2">
              <span className="text-[11px]">{t('voiceTraining.meSeparation')}</span>
              <Switch checked={runMeSeparation} onChange={setRunMeSeparation} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-[11px]">{t('voiceTraining.denoiseLowSnr')}</span>
              <Switch checked={runDenoiseLowSnr} onChange={setRunDenoiseLowSnr} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-[11px]">{t('voiceTraining.speakerFilter')}</span>
              <Switch checked={runSpeakerFilter} onChange={setRunSpeakerFilter} />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.minClipSec')}
              </span>
              <input
                type="number"
                min={1}
                max={10}
                step={0.5}
                value={minClipSec}
                onChange={(e) => setMinClipSec(Number(e.target.value) || 3)}
                className="form-input text-xs w-full font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.maxClipSec')}
              </span>
              <input
                type="number"
                min={5}
                max={30}
                step={1}
                value={maxClipSec}
                onChange={(e) => setMaxClipSec(Number(e.target.value) || 15)}
                className="form-input text-xs w-full font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.similarityThreshold')}
              </span>
              <input
                type="number"
                min={0.3}
                max={0.95}
                step={0.05}
                value={speakerThreshold}
                onChange={(e) => setSpeakerThreshold(Number(e.target.value) || 0.6)}
                className="form-input text-xs w-full font-mono"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={busy || !inputDir.trim() || !datasetDir.trim()}
            onClick={handlePrepareDataset}
            className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            <span>{t('voiceTraining.buildDatasetBtn')}</span>
          </button>

          {datasetReport && (
            <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] space-y-1 font-mono text-[11px]">
              <div>
                {t('voiceTraining.reportSummary', {
                  kept: datasetReport.keptClips,
                  train: datasetReport.trainClips,
                  val: datasetReport.valClips,
                  rate: datasetReport.targetSampleRate,
                })}
              </div>
              <div className="text-[var(--fg-dim)]">
                {t('voiceTraining.reportRejected', {
                  clip: datasetReport.rejectedClipping,
                  sim: datasetReport.rejectedSpeakerSim,
                  dur: datasetReport.rejectedDuration,
                  asr: datasetReport.rejectedAsrRate,
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'train' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.uvAvailable
                ? t('voiceTraining.uvReady')
                : t('voiceTraining.uvMissing')}
            </span>
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)] font-mono">
              AudioVAE: 16000 Hz (locked)
            </span>
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              VoxCPM 2 · Apache-2.0
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.runNameLabel')}
              </span>
              <input
                type="text"
                value={runName}
                onChange={(e) => setRunName(e.target.value)}
                className="form-input text-xs w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.presetLabel')}
              </span>
              <select
                value={preset}
                onChange={(e) => setPreset(e.target.value as VoiceTrainingPreset)}
                className="form-input text-xs w-full"
              >
                <option value="balanced">{t('voiceTraining.presetBalanced')}</option>
                <option value="expressive">{t('voiceTraining.presetExpressive')}</option>
                <option value="low_vram">{t('voiceTraining.presetLowVram')}</option>
              </select>
            </label>
          </div>

          <div className="space-y-1">
            <span className="font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.trainingOutputLabel')}
            </span>
            <PathInput
              mode="directory"
              value={outputDir}
              onChange={setOutputDir}
              placeholder="C:\audio\character_dataset\lora_out"
              dialogTitle={t('voiceTraining.trainingOutputLabel')}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.epochsLabel')}
              </span>
              <input
                type="number"
                min={1}
                max={5}
                value={epochs}
                onChange={(e) => setEpochs(Number(e.target.value) || 2)}
                className="form-input text-xs w-full font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">LoRA Rank</span>
              <input
                type="number"
                min={8}
                max={128}
                step={8}
                value={preset === 'expressive' ? 64 : loraRank}
                disabled={preset === 'expressive'}
                onChange={(e) => setLoraRank(Number(e.target.value) || 32)}
                className="form-input text-xs w-full font-mono disabled:opacity-60"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.profileLoraScaleLabel')}
              </span>
              <input
                type="number"
                min={0.1}
                max={1.5}
                step={0.05}
                value={loraScale}
                onChange={(e) => setLoraScale(Number(e.target.value) || 1.0)}
                className="form-input text-xs w-full font-mono"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 p-2 rounded border border-[var(--border)] bg-[var(--control-bg)]/40 cursor-pointer">
            <input
              type="checkbox"
              checked={voiceRightsConfirmed}
              onChange={(e) => setVoiceRightsConfirmed(e.target.checked)}
            />
            <span className="text-[11px]">{t('voiceTraining.rightsConfirm')}</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePreviewYaml}
              className="btn-secondary text-xs"
            >
              {t('voiceTraining.previewYamlBtn')}
            </button>
            {trainStatus.state === 'running' ? (
              <button
                type="button"
                onClick={handleStopTraining}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs text-[var(--c-errored)]"
              >
                <Square size={12} />
                <span>{t('voiceTraining.stopBtn')}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || !voiceRightsConfirmed || !datasetDir.trim() || !outputDir.trim()}
                onClick={handleStartTraining}
                className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
              >
                <Play size={12} />
                <span>{t('voiceTraining.startBtn')}</span>
              </button>
            )}
          </div>

          {trainStatus.state !== 'idle' && (
            <div className="space-y-1.5 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)]">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold uppercase">{trainStatus.state}</span>
                <span className="font-mono text-[var(--fg-dim)]">
                  step {trainStatus.step ?? 0}
                  {trainStatus.totalSteps ? `/${trainStatus.totalSteps}` : ''}
                  {trainStatus.loss != null ? ` · loss ${trainStatus.loss.toFixed(4)}` : ''}
                </span>
              </div>
              <ProgressBar percent={progressPct} variant="bar" />
              {trainStatus.logTail.length > 0 && (
                <pre className="max-h-28 overflow-auto text-[10px] font-mono text-[var(--fg-dim)] bg-[var(--control-bg)] p-2 rounded">
                  {trainStatus.logTail.slice(-12).join('\n')}
                </pre>
              )}
            </div>
          )}

          {yamlPreview && (
            <pre className="max-h-36 overflow-auto text-[10px] font-mono text-[var(--fg-dim)] bg-[var(--control-bg)] p-2.5 rounded border border-[var(--border)]">
              {yamlPreview}
            </pre>
          )}
        </div>
      )}

      {tab === 'activate' && (
        <div className="space-y-3">
          <p className="text-[var(--fg-dim)]">{t('voiceTraining.activateDesc')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.profileNameLabel')}
              </span>
              <input
                type="text"
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="Geralt (PL LoRA)"
                className="form-input text-xs w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.profileLoraScaleLabel')}
              </span>
              <input
                type="number"
                min={0.1}
                max={1.5}
                step={0.05}
                value={activateScale}
                onChange={(e) => setActivateScale(Number(e.target.value) || 0.75)}
                className="form-input text-xs w-full font-mono"
              />
            </label>
          </div>
          <div className="space-y-1">
            <span className="font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.profileLoraPathLabel')}
            </span>
            <ManagedPathInput
              category="model"
              value={loraPath}
              onChange={setLoraPath}
              placeholder={t('voiceTraining.profileLoraPathPlaceholder')}
              dialogTitle={t('voiceTraining.profileLoraDialogTitle')}
              filters={[{ name: 'LoRA Adapter', extensions: ['safetensors', 'pt', 'pth', 'bin', 'ckpt'] }]}
            />
          </div>
          <button
            type="button"
            disabled={busy || !profileName.trim() || !loraPath.trim()}
            onClick={handleActivateProfile}
            className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 size={13} />
            <span>{t('voiceTraining.activateBtn')}</span>
          </button>
        </div>
      )}
    </Modal>
  );
};
