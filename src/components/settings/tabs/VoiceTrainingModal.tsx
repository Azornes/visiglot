import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  CheckCircle2,
  CloudUpload,
  Cpu,
  Database,
  Download,
  FlaskConical,
  Loader2,
  PackageCheck,
  Pencil,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../../api/tauri';
import { useAudioDataUrlPreview } from '../../../hooks/useTtsAudioPlayback';
import { useTranslation } from '../../../i18n';
import { logger } from '../../../services/logger';
import { Modal, PathInput, ProgressBar, Switch } from '../../../shared-ui';
import { ManagedPathInput } from '../../common/ManagedPathInput';
import type {
  VoiceProfile,
  VoiceTrainingClipMeta,
  VoiceTrainingConfig,
  VoiceTrainingDatasetProgressEvent,
  VoiceTrainingDatasetReport,
  VoiceTrainingEngineDescriptor,
  VoiceTrainingEnvStatus,
  VoiceTrainingPreset,
  VoiceTrainingProgressEvent,
  VoiceTrainingQaSweepCandidateResult,
  VoiceTrainingSetupProgressEvent,
  VoiceTrainingStatus,
} from '../../../types';

interface VoiceTrainingModalProps {
  defaultLanguage?: string;
  commercialSafeMode?: boolean;
  onClose: () => void;
  onProfileActivated: (profile: VoiceProfile) => void;
}

type WizardTab = 'dataset' | 'train' | 'activate';

const DATASET_LANGUAGES = [
  { value: 'auto', label: 'Auto' },
  { value: 'pl', label: 'Polski (pl)' },
  { value: 'en', label: 'English (en)' },
  { value: 'de', label: 'Deutsch (de)' },
  { value: 'ar', label: 'العربية (ar)' },
  { value: 'fr', label: 'Français (fr)' },
  { value: 'es', label: 'Español (es)' },
  { value: 'it', label: 'Italiano (it)' },
  { value: 'pt', label: 'Português (pt)' },
  { value: 'ru', label: 'Русский (ru)' },
  { value: 'ja', label: '日本語 (ja)' },
  { value: 'ko', label: '한국어 (ko)' },
  { value: 'zh', label: '中文 (zh)' },
];

const STYLE_TAG_CHIPS = [
  '(whispering, tense)',
  '(angry, loud)',
  '(calm, warm)',
  '(laughing, playful)',
];

function joinChildPath(base: string, child: string): string {
  const trimmed = base.trim().replace(/[\\/]+$/, '');
  if (!trimmed) return child;
  const sep = trimmed.includes('\\') && !trimmed.includes('/') ? '\\' : '/';
  return `${trimmed}${sep}${child}`;
}

export const VoiceTrainingModal: React.FC<VoiceTrainingModalProps> = ({
  defaultLanguage = 'pl',
  commercialSafeMode = false,
  onClose,
  onProfileActivated,
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<WizardTab>('dataset');
  const [envStatus, setEnvStatus] = useState<VoiceTrainingEnvStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [qaBusy, setQaBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Step 1: Dataset Builder state
  const [inputDir, setInputDir] = useState('');
  const [datasetDir, setDatasetDir] = useState('');
  const [referenceAudioPath, setReferenceAudioPath] = useState('');
  const [language, setLanguage] = useState(defaultLanguage || 'pl');
  const [asrModel, setAsrModel] = useState('auto');
  const [secondaryAsrModel, setSecondaryAsrModel] = useState('none');
  const [dualAsrMaxWer, setDualAsrMaxWer] = useState(0.15);
  const [runMeSeparation, setRunMeSeparation] = useState(true);
  const [runDenoiseLowSnr, setRunDenoiseLowSnr] = useState(false);
  const [runSpeakerFilter, setRunSpeakerFilter] = useState(true);
  const [runSpeakerSubwindowCheck, setRunSpeakerSubwindowCheck] = useState(true);
  const [speakerThreshold, setSpeakerThreshold] = useState(0.6);
  const [minClipSec, setMinClipSec] = useState(3.0);
  const [maxClipSec, setMaxClipSec] = useState(15.0);
  const [datasetReport, setDatasetReport] = useState<VoiceTrainingDatasetReport | null>(null);
  const [datasetProgress, setDatasetProgress] =
    useState<VoiceTrainingDatasetProgressEvent | null>(null);
  const [clips, setClips] = useState<VoiceTrainingClipMeta[]>([]);
  const [showClips, setShowClips] = useState(false);
  const [editingClipPath, setEditingClipPath] = useState<string | null>(null);
  const [editingClipText, setEditingClipText] = useState('');

  // Step 2: Training state
  const [engines, setEngines] = useState<VoiceTrainingEngineDescriptor[]>([]);
  const [selectedEngineId, setSelectedEngineId] = useState('voxcpm2');
  const [runName, setRunName] = useState('character_voice');
  const [outputDir, setOutputDir] = useState('');
  const [preset, setPreset] = useState<VoiceTrainingPreset>('balanced');
  const [epochs, setEpochs] = useState(2);
  const [loraRank, setLoraRank] = useState(32);
  const [loraScale, setLoraScale] = useState(1.0);
  const [voiceRightsConfirmed, setVoiceRightsConfirmed] = useState(false);
  const [yamlPreview, setYamlPreview] = useState<string | null>(null);
  const [setupProgress, setSetupProgress] = useState<VoiceTrainingSetupProgressEvent | null>(null);
  const [trainStatus, setTrainStatus] = useState<VoiceTrainingStatus>({
    state: 'idle',
    logTail: [],
  });

  // Step 3: QA & Activate state
  const [profileName, setProfileName] = useState('');
  const [loraPath, setLoraPath] = useState('');
  const [activateScale, setActivateScale] = useState(0.75);
  const [cloudProvider, setCloudProvider] = useState<'runpod' | 'modal'>('runpod');
  const [mergeBasePath, setMergeBasePath] = useState('');
  const [mergeScriptPath, setMergeScriptPath] = useState('');
  const [mergeConverterBin, setMergeConverterBin] = useState('');
  const [mergeOutputPath, setMergeOutputPath] = useState('');
  const [mergeQuantType, setMergeQuantType] = useState('q8_0');
  const [showMergeExport, setShowMergeExport] = useState(false);
  const [qaResults, setQaResults] = useState<VoiceTrainingQaSweepCandidateResult[]>([]);
  const [playingQaId, setPlayingQaId] = useState<string | null>(null);
  const qaAudioRef = useRef<HTMLAudioElement | null>(null);

  const {
    playingKey: playingClipPath,
    stopPreview: stopClipPreview,
    playFromPath: playClipFromPath,
  } = useAudioDataUrlPreview<string>(api.readDubbingAudioDataUrl);

  const stopQaAudio = () => {
    if (qaAudioRef.current) {
      qaAudioRef.current.pause();
      qaAudioRef.current = null;
    }
    setPlayingQaId(null);
  };

  useEffect(() => {
    void api
      .voiceTrainingListEngines()
      .then(setEngines)
      .catch((err) => logger.warn('VoiceTraining', 'Failed listing training engines', err));
    void api
      .voiceTrainingGetStatus()
      .then(setTrainStatus)
      .catch((err) => logger.warn('VoiceTraining', 'Failed checking training status', err));

    const unlisteners: Array<() => void> = [];
    void listen<VoiceTrainingDatasetProgressEvent>('voice-training://dataset-progress', (ev) => {
      setDatasetProgress(ev.payload);
    }).then((u) => unlisteners.push(u));
    void listen<VoiceTrainingSetupProgressEvent>('voice-training://setup-progress', (ev) => {
      setSetupProgress(ev.payload);
    }).then((u) => unlisteners.push(u));
    void listen<VoiceTrainingProgressEvent>('voice-training://progress', (ev) => {
      setTrainStatus((prev) => ({
        ...prev,
        state: ev.payload.state,
        step: ev.payload.step ?? prev.step,
        totalSteps: ev.payload.totalSteps ?? prev.totalSteps,
        epoch: ev.payload.epoch ?? prev.epoch,
        loss: ev.payload.loss ?? prev.loss,
        diffLoss: ev.payload.diffLoss ?? prev.diffLoss,
        valLoss: ev.payload.valLoss ?? prev.valLoss,
        logTail: [...prev.logTail.slice(-79), ev.payload.message],
      }));
    }).then((u) => unlisteners.push(u));

    return () => {
      stopClipPreview();
      stopQaAudio();
      for (const fn of unlisteners) fn();
    };
  }, [stopClipPreview]);

  useEffect(() => {
    void api
      .voiceTrainingGetEnvStatus(selectedEngineId)
      .then(setEnvStatus)
      .catch((err) => logger.warn('VoiceTraining', 'Failed checking env status', err));
  }, [selectedEngineId]);

  const activeEngine = engines.find((e) => e.id === selectedEngineId);

  const buildTrainingConfig = (): VoiceTrainingConfig => ({
    engineId: selectedEngineId,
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

  const handleLoadClips = async (dir: string) => {
    if (!dir.trim()) return;
    try {
      const list = await api.voiceTrainingListDatasetClips(dir.trim());
      setClips(list);
      setShowClips(true);
    } catch (err) {
      logger.warn('VoiceTraining', 'Failed listing dataset clips', err);
    }
  };

  const handleDeleteClip = async (clipPath: string) => {
    if (!datasetDir.trim()) return;
    try {
      if (playingClipPath === clipPath) stopClipPreview();
      if (editingClipPath === clipPath) setEditingClipPath(null);
      const remaining = await api.voiceTrainingDeleteDatasetClip(datasetDir.trim(), clipPath);
      setClips(remaining);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleSaveClipText = async (clipPath: string) => {
    if (!datasetDir.trim() || !editingClipText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await api.voiceTrainingUpdateDatasetClip(
        datasetDir.trim(),
        clipPath,
        editingClipText.trim()
      );
      setClips(updated);
      setEditingClipPath(null);
      setInfoMsg(t('voiceTraining.clipTextSaved'));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePrepareDataset = async () => {
    if (!inputDir.trim() || !datasetDir.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setDatasetProgress({
      stage: 'starting',
      fileIndex: 0,
      totalFiles: 0,
      keptClips: 0,
      candidateSegments: 0,
      percent: 0,
      message: '...',
    });
    try {
      const report = await api.voiceTrainingPrepareDataset({
        inputDir: inputDir.trim(),
        outputDir: datasetDir.trim(),
        referenceAudioPath: referenceAudioPath.trim() || null,
        targetModel: selectedEngineId,
        runMeSeparation,
        runDenoiseLowSnr,
        runSpeakerFilter,
        runSpeakerSubwindowCheck,
        speakerSimilarityThreshold: speakerThreshold,
        secondaryAsrModel: secondaryAsrModel === 'none' ? null : secondaryAsrModel,
        dualAsrMaxWer,
        minClipSec,
        maxClipSec,
        paddingMs: 250,
        valRatio: 0.05,
        language,
        asrModel,
        speakerModel: 'redimnet2-plus-lmft',
        stripBracketTags: false,
        commercialSafeMode,
      });
      setDatasetReport(report);
      setInfoMsg(
        t('voiceTraining.datasetReady', {
          clips: report.keptClips,
          minutes: (report.totalDurationSec / 60).toFixed(1),
        })
      );
      if (!outputDir.trim()) {
        setOutputDir(joinChildPath(datasetDir, 'lora_out'));
      }
      if (!profileName.trim()) {
        setProfileName(runName.trim());
      }
      await handleLoadClips(datasetDir);
    } catch (err) {
      logger.error('VoiceTraining', 'Dataset preparation failed', err);
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelDataset = async () => {
    try {
      await api.voiceTrainingCancelDataset();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleInstallEnv = async () => {
    setSetupBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const probe = await api.voiceTrainingInstallEnv(selectedEngineId);
      const updated = await api.voiceTrainingGetEnvStatus(selectedEngineId);
      setEnvStatus({
        ...updated,
        cudaAvailable: probe.cudaAvailable,
        gpuName: probe.gpuName,
        gpuVramMb: probe.gpuVramMb,
        recommendedPreset: probe.recommendedPreset,
      });
      if (
        probe.recommendedPreset === 'low_vram' ||
        probe.recommendedPreset === 'balanced' ||
        probe.recommendedPreset === 'expressive'
      ) {
        setPreset(probe.recommendedPreset);
      }
      setInfoMsg(
        probe.cudaAvailable
          ? t('voiceTraining.installDoneCuda', {
              gpu: probe.gpuName || 'CUDA GPU',
              vram: Math.round((probe.gpuVramMb ?? 0) / 1024),
              preset: probe.recommendedPreset,
            })
          : t('voiceTraining.installDoneNoCuda')
      );
    } catch (err) {
      logger.error('VoiceTraining', 'Environment setup failed', err);
      setErrorMsg(String(err));
    } finally {
      setSetupBusy(false);
    }
  };

  const handleProbeCuda = async () => {
    setSetupBusy(true);
    setErrorMsg(null);
    try {
      const probe = await api.voiceTrainingProbeCuda(selectedEngineId);
      setEnvStatus((prev) =>
        prev
          ? {
              ...prev,
              cudaAvailable: probe.cudaAvailable,
              gpuName: probe.gpuName,
              gpuVramMb: probe.gpuVramMb,
              recommendedPreset: probe.recommendedPreset,
            }
          : prev
      );
      if (
        probe.recommendedPreset === 'low_vram' ||
        probe.recommendedPreset === 'balanced' ||
        probe.recommendedPreset === 'expressive'
      ) {
        setPreset(probe.recommendedPreset);
      }
      if (probe.error) setErrorMsg(probe.error);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setSetupBusy(false);
    }
  };

  const handlePreviewYaml = async () => {
    setErrorMsg(null);
    try {
      const configText = await api.voiceTrainingBuildEngineConfig(buildTrainingConfig());
      setYamlPreview(configText);
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleExportCloudBundle = async () => {
    const out = outputDir.trim() || datasetDir.trim();
    if (!out) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await api.voiceTrainingExportCloudBundle({
        config: buildTrainingConfig(),
        provider: cloudProvider,
        outputDir: out,
      });
      setInfoMsg(t('voiceTraining.cloudBundleExported', { path: res.bundleDir }));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExportMergedGguf = async () => {
    if (
      !loraPath.trim() ||
      !mergeBasePath.trim() ||
      !mergeScriptPath.trim() ||
      !mergeConverterBin.trim() ||
      !mergeOutputPath.trim()
    ) {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await api.voiceTrainingExportMergedGguf({
        loraPath: loraPath.trim(),
        baseModelPath: mergeBasePath.trim(),
        mergeScriptPath: mergeScriptPath.trim(),
        audiocppGgufBin: mergeConverterBin.trim(),
        outputGgufPath: mergeOutputPath.trim(),
        quantType: mergeQuantType,
      });
      setInfoMsg(t('voiceTraining.mergeExportDone', { path: res.outputGgufPath }));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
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

  const handleRunQaSweep = async () => {
    const dir = outputDir.trim();
    if (!dir) return;
    setQaBusy(true);
    setErrorMsg(null);
    stopQaAudio();
    try {
      const results = await api.voiceTrainingRunQaSweep({
        outputDir: dir,
        modelId: 'voxcpm',
        language,
        referenceAudioPath: referenceAudioPath.trim() || null,
        loraScales: [0.5, 0.75, 1.0],
        asrModel,
        speakerModel: 'redimnet2-plus-lmft',
        maxAdapters: 3,
      });
      setQaResults(results);
      if (results.length > 0) {
        setLoraPath(results[0].score.loraPath);
        setActivateScale(results[0].score.loraScale);
      }
    } catch (err) {
      logger.error('VoiceTraining', 'QA sweep failed', err);
      setErrorMsg(String(err));
    } finally {
      setQaBusy(false);
    }
  };

  const handleToggleQaPreview = (cand: VoiceTrainingQaSweepCandidateResult) => {
    const id = cand.score.id;
    if (playingQaId === id) {
      stopQaAudio();
      return;
    }
    if (!cand.previewAudioBase64) return;
    stopQaAudio();
    const audio = new Audio(`data:audio/wav;base64,${cand.previewAudioBase64}`);
    qaAudioRef.current = audio;
    setPlayingQaId(id);
    audio.onended = () => setPlayingQaId(null);
    void audio.play().catch(() => setPlayingQaId(null));
  };

  const handleActivateProfile = async (overridePath?: string, overrideScale?: number) => {
    const targetPath = (overridePath ?? loraPath).trim();
    const targetScale = overrideScale ?? activateScale;
    const targetName = profileName.trim() || runName.trim();
    if (!targetName || !targetPath) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const profile = await api.voiceTrainingActivateProfile({
        name: targetName,
        loraPath: targetPath,
        loraScale: targetScale,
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
      onClose={() => {
        stopClipPreview();
        stopQaAudio();
        onClose();
      }}
      title={t('voiceTraining.title')}
      maxWidth="760px"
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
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
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.languageLabel')}
              </span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="form-input text-xs w-full"
              >
                {DATASET_LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.asrModelLabel', { defaultValue: 'ASR Model' })}
              </span>
              <select
                value={asrModel}
                onChange={(e) => setAsrModel(e.target.value)}
                className="form-input text-xs w-full"
              >
                <option value="auto">
                  {t('voiceTraining.asrAutoOption', {
                    defaultValue: 'Auto (Whisper for PL)',
                  })}
                </option>
                <option value="whisper">Whisper (GGUF)</option>
                <option value="parakeet">Parakeet TDT v3</option>
                <option value="qwen3-asr">Qwen3-ASR</option>
                <option value="crisperwhisper">CrisperWhisper</option>
              </select>
            </label>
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
            <label className="flex items-center justify-between gap-2 sm:col-span-3 pt-1 border-t border-[var(--border)]/40">
              <span className="text-[11px]">{t('voiceTraining.subwindowCheckLabel')}</span>
              <Switch
                checked={runSpeakerSubwindowCheck}
                onChange={setRunSpeakerSubwindowCheck}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.secondaryAsrLabel')}
              </span>
              <select
                value={secondaryAsrModel}
                onChange={(e) => setSecondaryAsrModel(e.target.value)}
                className="form-input text-xs w-full"
              >
                <option value="none">{t('voiceTraining.secondaryAsrNone')}</option>
                <option value="whisper">Whisper (GGUF)</option>
                <option value="parakeet">Parakeet TDT v3</option>
                <option value="qwen3-asr">Qwen3-ASR</option>
                <option value="crisperwhisper">CrisperWhisper</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.dualAsrMaxWerLabel')}
              </span>
              <input
                type="number"
                min={0.05}
                max={0.5}
                step={0.05}
                disabled={secondaryAsrModel === 'none'}
                value={dualAsrMaxWer}
                onChange={(e) => setDualAsrMaxWer(Number(e.target.value) || 0.15)}
                className="form-input text-xs w-full font-mono disabled:opacity-50"
              />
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !inputDir.trim() || !datasetDir.trim()}
              onClick={handlePrepareDataset}
              className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              <span>{t('voiceTraining.buildDatasetBtn')}</span>
            </button>
            {busy && (
              <button
                type="button"
                onClick={handleCancelDataset}
                className="btn-secondary inline-flex items-center gap-1.5 text-[var(--c-errored)]"
              >
                <Square size={12} />
                <span>{t('common.cancel')}</span>
              </button>
            )}
            {datasetDir.trim() && (
              <button
                type="button"
                onClick={() => void handleLoadClips(datasetDir)}
                className="btn-secondary text-xs"
              >
                {t('voiceTraining.loadClipsBtn')}
              </button>
            )}
          </div>

          {datasetProgress && busy && (
            <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span>{datasetProgress.message}</span>
                <span className="font-mono text-[var(--fg-dim)]">
                  {datasetProgress.keptClips} clips · {Math.round(datasetProgress.percent)}%
                </span>
              </div>
              <ProgressBar percent={datasetProgress.percent} variant="bar" />
            </div>
          )}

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
                {(datasetReport.rejectedSpeakerOverlap > 0 || datasetReport.rejectedDualAsr > 0) && (
                  <span className="ms-2">
                    {t('voiceTraining.reportRejectedExtra', {
                      overlap: datasetReport.rejectedSpeakerOverlap,
                      dualAsr: datasetReport.rejectedDualAsr,
                    })}
                  </span>
                )}
              </div>
            </div>
          )}

          {showClips && clips.length > 0 && (
            <div className="max-h-60 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] divide-y divide-[var(--border)]/50">
              {clips.slice(0, 50).map((clip) => {
                const isEditing = editingClipPath === clip.path;
                return (
                  <div key={clip.path} className="px-2.5 py-1.5 text-[11px] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[var(--fg)]">{clip.text}</div>
                        <div className="text-[10px] font-mono text-[var(--fg-dim)]">
                          {clip.durationSec.toFixed(1)}s · SNR {clip.snrDb.toFixed(0)} dB
                          {clip.speakerSimilarity != null
                            ? ` · sim ${clip.speakerSimilarity.toFixed(2)}`
                            : ''}{' '}
                          · {clip.split}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            setEditingClipPath(null);
                          } else {
                            setEditingClipPath(clip.path);
                            setEditingClipText(clip.text);
                          }
                        }}
                        className="btn-secondary !px-2 !py-1"
                        title={t('voiceTraining.editClipBtn')}
                      >
                        {isEditing ? <X size={10} /> : <Pencil size={10} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (playingClipPath === clip.path) {
                            stopClipPreview();
                          } else {
                            void playClipFromPath(clip.path, clip.path);
                          }
                        }}
                        className="btn-secondary !px-2 !py-1"
                        title={t('voiceTraining.playClipBtn')}
                      >
                        {playingClipPath === clip.path ? <Square size={10} /> : <Play size={10} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteClip(clip.path)}
                        className="btn-secondary !px-2 !py-1 text-[var(--c-errored)]"
                        title={t('common.delete')}
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                    {isEditing && (
                      <div className="space-y-1.5 pt-1">
                        <input
                          type="text"
                          value={editingClipText}
                          onChange={(e) => setEditingClipText(e.target.value)}
                          className="form-input text-[11px] w-full"
                        />
                        <div className="flex flex-wrap items-center gap-1">
                          {STYLE_TAG_CHIPS.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() =>
                                setEditingClipText((prev) =>
                                  prev.startsWith('(') ? prev : `${chip} ${prev}`
                                )
                              }
                              className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--control-bg)] border border-[var(--border)] hover:bg-[var(--panel-hover)]"
                            >
                              {chip}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={busy || !editingClipText.trim()}
                            onClick={() => void handleSaveClipText(clip.path)}
                            className="btn-primary !px-2 !py-0.5 text-[10px] ms-auto"
                          >
                            {t('common.save')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'train' && (
        <div className="space-y-3">
          {engines.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--fg-heading)]">
                  {t('voiceTraining.engineLabel')}
                </span>
                {envStatus?.engineDir && (
                  <span className="text-[10px] font-mono text-[var(--fg-dim)] truncate max-w-[60%]">
                    {t('voiceTraining.isolatedVenvHint', { engine: selectedEngineId })}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {engines.map((eng) => {
                  const selected = eng.id === selectedEngineId;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => setSelectedEngineId(eng.id)}
                      className={`text-left p-2 rounded-lg border transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                          : 'border-[var(--border)] bg-[var(--control-bg)]/40 hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      <div className="text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                        {eng.id}
                      </div>
                      <div className="text-[10px] text-[var(--fg-dim)] truncate">
                        {eng.license} · {eng.sampleRate} Hz · ≥{eng.minVramGb} GB
                      </div>
                      <div className="flex items-center gap-1 mt-1 text-[9px] font-mono">
                        <span
                          className={`px-1 rounded ${
                            eng.status === 'ready'
                              ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                              : 'bg-[var(--c-processing)]/15 text-[var(--c-processing)]'
                          }`}
                        >
                          {eng.status}
                        </span>
                        {eng.runtimeLoraSupported && (
                          <span className="px-1 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            GGUF LoRA
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.uvAvailable ? t('voiceTraining.uvReady') : t('voiceTraining.uvMissing')}
            </span>
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.scriptExists
                ? t('voiceTraining.scriptReady')
                : t('voiceTraining.scriptMissing')}
            </span>
            {envStatus?.cudaAvailable !== null && envStatus?.cudaAvailable !== undefined && (
              <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)] font-mono">
                {envStatus.cudaAvailable
                  ? `${envStatus.gpuName ?? 'CUDA'} · ${Math.round((envStatus.gpuVramMb ?? 0) / 1024)} GB`
                  : 'CUDA N/A'}
              </span>
            )}
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)] font-mono">
              {activeEngine ? `${activeEngine.sampleRate} Hz` : '16000 Hz'}
            </span>
            <button
              type="button"
              disabled={setupBusy}
              onClick={handleInstallEnv}
              className="btn-secondary inline-flex items-center gap-1 text-[11px] !py-1"
            >
              {setupBusy ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
              <span>{t('voiceTraining.installEnvBtn')}</span>
            </button>
            {envStatus?.uvAvailable && (
              <button
                type="button"
                disabled={setupBusy}
                onClick={handleProbeCuda}
                className="btn-secondary text-[11px] !py-1"
              >
                {t('voiceTraining.probeCudaBtn')}
              </button>
            )}
          </div>

          {setupProgress && (setupBusy || setupProgress.percent < 100) && (
            <div className="p-2 rounded border border-[var(--border)] bg-[var(--panel)] space-y-1">
              <div className="text-[11px]">{setupProgress.message}</div>
              <ProgressBar percent={setupProgress.percent} variant="bar" />
            </div>
          )}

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

          {activeEngine?.status === 'experimental' && !envStatus?.scriptExists && (
            <div className="px-3 py-2 rounded-md border border-[var(--c-processing)]/40 bg-[var(--c-processing)]/10 text-[var(--fg)] text-[11px]">
              {t('voiceTraining.experimentalScriptNotice', {
                engine: activeEngine.id,
                script: activeEngine.scriptFilename,
                repo: activeEngine.repoUrl,
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handlePreviewYaml} className="btn-secondary text-xs">
              {t('voiceTraining.previewYamlBtn')}
            </button>
            <div className="flex items-center gap-1">
              <select
                value={cloudProvider}
                onChange={(e) => setCloudProvider(e.target.value as 'runpod' | 'modal')}
                className="form-input text-xs !py-1"
              >
                <option value="runpod">RunPod</option>
                <option value="modal">Modal</option>
              </select>
              <button
                type="button"
                disabled={busy || (!outputDir.trim() && !datasetDir.trim())}
                onClick={() => void handleExportCloudBundle()}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
              >
                <CloudUpload size={12} />
                <span>{t('voiceTraining.exportCloudBtn')}</span>
              </button>
            </div>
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
                disabled={
                  busy ||
                  !voiceRightsConfirmed ||
                  !datasetDir.trim() ||
                  !outputDir.trim() ||
                  (activeEngine?.status === 'experimental' && !envStatus?.scriptExists)
                }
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
                  {trainStatus.valLoss != null ? ` · val ${trainStatus.valLoss.toFixed(4)}` : ''}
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

          <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.qaSweepTitle')}
              </span>
              <button
                type="button"
                disabled={qaBusy || !outputDir.trim()}
                onClick={handleRunQaSweep}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
              >
                {qaBusy ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <FlaskConical size={12} />
                )}
                <span>{t('voiceTraining.runQaSweepBtn')}</span>
              </button>
            </div>
            {qaResults.length > 0 && (
              <div className="space-y-1.5">
                {qaResults.slice(0, 3).map((cand, idx) => (
                  <div
                    key={cand.score.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 rounded border border-[var(--border)] bg-[var(--panel)]"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-[var(--fg-heading)]">
                          #{idx + 1} {cand.score.id}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            cand.score.passedHardGate
                              ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                              : 'bg-[var(--c-errored)]/15 text-[var(--c-errored)]'
                          }`}
                        >
                          {cand.score.passedHardGate ? 'PASS' : 'GATE FAIL'}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-[var(--fg-dim)]">
                        score {cand.score.compositeScore.toFixed(3)} · WER{' '}
                        {(cand.score.werClip * 100).toFixed(1)}% · SIM{' '}
                        {cand.score.avgSpeakerSimilarity.toFixed(2)} · done{' '}
                        {(cand.score.completionRate * 100).toFixed(0)}%
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {cand.previewAudioBase64 && (
                        <button
                          type="button"
                          onClick={() => handleToggleQaPreview(cand)}
                          className="btn-secondary !px-2 !py-1"
                        >
                          {playingQaId === cand.score.id ? (
                            <Square size={11} />
                          ) : (
                            <Play size={11} />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleActivateProfile(cand.score.loraPath, cand.score.loraScale)
                        }
                        className="btn-primary !px-2.5 !py-1 text-[11px]"
                      >
                        {t('voiceTraining.activateBtn')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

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
              filters={[
                { name: 'LoRA Adapter', extensions: ['safetensors', 'pt', 'pth', 'bin', 'ckpt'] },
              ]}
            />
          </div>
          <button
            type="button"
            disabled={busy || !profileName.trim() || !loraPath.trim()}
            onClick={() => void handleActivateProfile()}
            className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 size={13} />
            <span>{t('voiceTraining.activateBtn')}</span>
          </button>

          <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-2">
            <button
              type="button"
              onClick={() => setShowMergeExport((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-heading)] cursor-pointer"
            >
              <PackageCheck size={13} />
              <span>{t('voiceTraining.mergeGgufToggle')}</span>
            </button>
            {showMergeExport && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] text-[var(--fg-dim)]">
                  {t('voiceTraining.mergeGgufDesc')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <PathInput
                    value={mergeBasePath}
                    onChange={setMergeBasePath}
                    placeholder={t('voiceTraining.mergeBasePlaceholder')}
                    dialogTitle={t('voiceTraining.mergeBasePlaceholder')}
                  />
                  <PathInput
                    value={mergeScriptPath}
                    onChange={setMergeScriptPath}
                    placeholder="tools/lora/merge_lora.py"
                    dialogTitle="merge_lora.py"
                  />
                  <PathInput
                    value={mergeConverterBin}
                    onChange={setMergeConverterBin}
                    placeholder="audiocpp_gguf.exe"
                    dialogTitle="audiocpp_gguf"
                  />
                  <PathInput
                    value={mergeOutputPath}
                    onChange={setMergeOutputPath}
                    placeholder="merged_voice_q8_0.gguf"
                    dialogTitle={t('voiceTraining.mergeOutputPlaceholder')}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={mergeQuantType}
                    onChange={(e) => setMergeQuantType(e.target.value)}
                    className="form-input text-xs"
                  >
                    <option value="q8_0">q8_0</option>
                    <option value="bf16">bf16</option>
                    <option value="f16">f16</option>
                    <option value="q4_k">q4_k</option>
                  </select>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      !loraPath.trim() ||
                      !mergeBasePath.trim() ||
                      !mergeScriptPath.trim() ||
                      !mergeConverterBin.trim() ||
                      !mergeOutputPath.trim()
                    }
                    onClick={() => void handleExportMergedGguf()}
                    className="btn-secondary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
                  >
                    <PackageCheck size={12} />
                    <span>{t('voiceTraining.mergeExportBtn')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
