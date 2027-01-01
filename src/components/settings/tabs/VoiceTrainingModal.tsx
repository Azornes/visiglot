import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open as openFileDialog } from '@tauri-apps/plugin-dialog';
import {
  CheckCircle2,
  CloudUpload,
  Cpu,
  Database,
  Download,
  FlaskConical,
  FolderOpen,
  Loader2,
  PackageCheck,
  Pencil,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../../../api/tauri';
import { useAudioDataUrlPreview } from '../../../hooks/useTtsAudioPlayback';
import { useTranslation } from '../../../i18n';
import { logger } from '../../../services/logger';
import {
  checkTrainingConfigWarnings,
  getPolishTrainingProfile,
} from '../../../services/voicePolishAdvisor';
import { Modal, PathInput, ProgressBar, Switch } from '../../../shared-ui';
import {
  computeDownloadFraction,
  formatDownloadEta,
  formatModelBytes,
} from '../../../utils/modelCenter';
import { ManagedPathInput } from '../../common/ManagedPathInput';
import type {
  PythonModelDownloadProgress,
  RuntimeModelInventoryItem,
  TorchRuntimeProfileChoice,
  VoiceProfile,
  VoiceTrainingClipMeta,
  VoiceTrainingConfig,
  VoiceTrainingCudaProbeResult,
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

type WizardTab = 'oneclick' | 'dataset' | 'train' | 'activate';
type PipelineStage = 'idle' | 'dataset' | 'env' | 'train' | 'qa' | 'done' | 'error';
type EngineCategoryFilter = 'all' | 'tts' | 'asr' | 'music';

const ALL_MERGE_FAMILIES = [
  'voxcpm2',
  'voxcpm1',
  'qwen3_tts',
  'cosyvoice3',
  'vibevoice',
  'f5_tts',
  'outetts',
  'fish_audio',
  'qwen3_asr',
  'audio_flamingo',
  'ace_step',
  'yue2',
] as const;

function engineToRuntimeModelId(engineId: string): string {
  switch (engineId) {
    case 'voxcpm2':
      return 'voxcpm';
    case 'fish-s2-pro':
      return 'fish-speech';
    case 'fish-drama3':
      return 'drama-3';
    default:
      return engineId;
  }
}

function engineToProfileModelId(engineId: string): string {
  switch (engineId) {
    case 'voxcpm2':
      return 'openbmb/VoxCPM2';
    case 'voxcpm1':
      return 'openbmb/VoxCPM-0.5B';
    case 'fish-s2-pro':
      return 'fish-speech';
    case 'fish-drama3':
      return 'drama-3';
    default:
      return engineId;
  }
}

function engineToCatalogTarget(engineId: string): {
  backend: string;
  modelPath: string;
  hfRepo: string;
} | null {
  switch (engineId) {
    case 'voxcpm2':
      return { backend: 'voxcpm', modelPath: 'openbmb/VoxCPM2', hfRepo: 'openbmb/VoxCPM2' };
    case 'voxcpm1':
      return { backend: 'audiocpp', modelPath: 'voxcpm1', hfRepo: 'openbmb/VoxCPM-0.5B' };
    case 'qwen3-tts-0.6b-base':
      return {
        backend: 'audiocpp',
        modelPath: 'qwen3-tts-0.6b-base',
        hfRepo: 'Qwen/Qwen3-TTS-12Hz-0.6B-Base',
      };
    case 'qwen3-tts-1.7b-base':
      return {
        backend: 'audiocpp',
        modelPath: 'qwen3-tts-1.7b-base',
        hfRepo: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base',
      };
    case 'omnivoice':
      return { backend: 'audiocpp', modelPath: 'omnivoice', hfRepo: 'k2-fsa/OmniVoice' };
    case 'cosyvoice3':
      return {
        backend: 'audiocpp',
        modelPath: 'cosyvoice3',
        hfRepo: 'FunAudioLLM/Fun-CosyVoice3-0.5B-2512',
      };
    case 'vibevoice':
      return {
        backend: 'audiocpp',
        modelPath: 'vibevoice',
        hfRepo: 'microsoft/VibeVoice-1.5B',
      };
    case 'f5-tts':
      return { backend: 'audiocpp', modelPath: 'f5-tts', hfRepo: 'SWivid/F5-TTS' };
    case 'outetts-1.0':
      return {
        backend: 'audiocpp',
        modelPath: 'outetts-1.0',
        hfRepo: 'OuteAI/Llama-OuteTTS-1.0-1B',
      };
    case 'irodori-tts-v5':
      return {
        backend: 'audiocpp',
        modelPath: 'irodori-tts-v5',
        hfRepo: 'Aratako/Irodori-TTS-v5-Small',
      };
    case 'ace-step-1.5':
      return {
        backend: 'audiocpp',
        modelPath: 'ace-step-1.5',
        hfRepo: 'ACE-Step/Ace-Step1.5',
      };
    case 'ace-music-v1-flash':
      return {
        backend: 'audiocpp',
        modelPath: 'ace-music-v1-flash',
        hfRepo: 'ACE-Music/ACE-Music-V1-Flash',
      };
    case 'yue2':
      return { backend: 'audiocpp', modelPath: 'yue2', hfRepo: 'm-a-p/YuE2-3B' };
    case 'audio-flamingo':
      return {
        backend: 'audiocpp',
        modelPath: 'audio-flamingo',
        hfRepo: 'nvidia/audio-flamingo-3-hf',
      };
    case 'chatterbox':
      return {
        backend: 'audiocpp',
        modelPath: 'chatterbox',
        hfRepo: 'ResembleAI/chatterbox',
      };
    case 'fish-s2-pro':
      return {
        backend: 'fish-speech',
        modelPath: 'fishaudio/s2-pro',
        hfRepo: 'fishaudio/s2-pro',
      };
    case 'fish-drama3':
      return {
        backend: 'audiocpp',
        modelPath: 'drama-3',
        hfRepo: 'fishaudio/drama-3',
      };
    case 'zonos3-mini':
      return {
        backend: 'audiocpp',
        modelPath: 'zonos3-mini',
        hfRepo: 'Zyphra/ZONOS3-Mini',
      };
    case 'qwen3-asr':
      return {
        backend: 'qwen3-asr',
        modelPath: 'Qwen/Qwen3-ASR-1.7B',
        hfRepo: 'Qwen/Qwen3-ASR-1.7B',
      };
    default:
      return null;
  }
}

function parentDirOf(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  return idx > 0 ? cleaned.slice(0, idx) : cleaned;
}

function baseNameOf(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
}

function formatEta(seconds?: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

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
  const [tab, setTab] = useState<WizardTab>('oneclick');
  const [envStatus, setEnvStatus] = useState<VoiceTrainingEnvStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [qaBusy, setQaBusy] = useState(false);
  const [oneClickBusy, setOneClickBusy] = useState(false);
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>('idle');
  const [failedStageLabel, setFailedStageLabel] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [includeBaseline, setIncludeBaseline] = useState(true);
  const [speakerModel, setSpeakerModel] = useState('wespeaker-resnet34-lm');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const trainStatusRef = useRef<VoiceTrainingStatus>({ state: 'idle', logTail: [] });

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
  const [torchProfile, setTorchProfile] = useState<TorchRuntimeProfileChoice>('auto');
  const [lastProbe, setLastProbe] = useState<VoiceTrainingCudaProbeResult | null>(null);
  const [engineCategoryFilter, setEngineCategoryFilter] = useState<EngineCategoryFilter>('all');
  const [showRestrictedEngines, setShowRestrictedEngines] = useState(!commercialSafeMode);
  const [customScriptPath, setCustomScriptPath] = useState('');
  const [baseModelPath, setBaseModelPath] = useState('');
  const [hfBaseItem, setHfBaseItem] = useState<RuntimeModelInventoryItem | null>(null);
  const [hfBaseLoading, setHfBaseLoading] = useState(false);
  const [hfBaseJobId, setHfBaseJobId] = useState<string | null>(null);
  const [hfBaseProgress, setHfBaseProgress] = useState<PythonModelDownloadProgress | null>(null);
  const hfPollCancelledRef = useRef(false);
  const [runName, setRunName] = useState('character_voice');
  const [outputDir, setOutputDir] = useState('');
  const [preset, setPreset] = useState<VoiceTrainingPreset>('balanced');
  const [epochs, setEpochs] = useState(2);
  const [learningRate, setLearningRate] = useState(1e-4);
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
  const [mergeFamily, setMergeFamily] = useState('voxcpm2');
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
    hfPollCancelledRef.current = false;
    return () => {
      hfPollCancelledRef.current = true;
    };
  }, []);

  const refreshHfBaseStatus = async (engineId: string): Promise<RuntimeModelInventoryItem | null> => {
    const target = engineToCatalogTarget(engineId);
    if (!target) {
      setHfBaseItem(null);
      return null;
    }
    setHfBaseLoading(true);
    try {
      const items = await api.getRuntimeModelInventory([
        {
          backend: target.backend,
          displayName: target.hfRepo,
          modelPath: target.modelPath,
        },
      ]);
      const item = items[0] ?? null;
      if (!hfPollCancelledRef.current) setHfBaseItem(item);
      return item;
    } catch {
      if (!hfPollCancelledRef.current) setHfBaseItem(null);
      return null;
    } finally {
      if (!hfPollCancelledRef.current) setHfBaseLoading(false);
    }
  };

  useEffect(() => {
    const target = engineToCatalogTarget(selectedEngineId);
    let active = true;
    if (!target) {
      return;
    }
    api
      .getRuntimeModelInventory([
        {
          backend: target.backend,
          displayName: target.hfRepo,
          modelPath: target.modelPath,
        },
      ])
      .then((items) => {
        if (active) setHfBaseItem(items[0] ?? null);
      })
      .catch(() => {
        if (active) setHfBaseItem(null);
      });
    return () => {
      active = false;
    };
  }, [selectedEngineId]);

  const downloadHfBaseWeights = async (engineId: string): Promise<void> => {
    const target = engineToCatalogTarget(engineId);
    if (!target) return;
    setErrorMsg(null);
    setHfBaseProgress(null);
    const job = await api.startRuntimeModelDownload({
      backend: target.backend,
      modelPath: target.modelPath,
      format: 'hf',
    });
    if (!hfPollCancelledRef.current) setHfBaseJobId(job.jobId);
    try {
      while (!hfPollCancelledRef.current) {
        const st = await api.getRuntimeModelDownloadStatus(job.jobId);
        if (hfPollCancelledRef.current) return;
        if (st.progressPayload) {
          setHfBaseProgress(st.progressPayload);
        }
        if (st.status === 'completed') {
          await refreshHfBaseStatus(engineId);
          return;
        }
        if (st.status === 'cancelled') {
          throw new Error(t('voiceTraining.hfBaseCancelled'));
        }
        if (st.status === 'failed') {
          throw new Error(st.error || t('modelCenter.downloadFailed'));
        }
        await new Promise((resolve) => window.setTimeout(resolve, 900));
      }
    } finally {
      if (!hfPollCancelledRef.current) {
        setHfBaseJobId(null);
        setHfBaseProgress(null);
      }
    }
  };

  const handleManualHfBaseDownload = async () => {
    try {
      await downloadHfBaseWeights(selectedEngineId);
      setInfoMsg(t('voiceTraining.hfBaseDownloadComplete'));
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleCancelHfBaseDownload = async () => {
    if (!hfBaseJobId) return;
    try {
      await api.cancelRuntimeModelDownload(hfBaseJobId);
    } catch {
      // ignore cancel race
    }
  };

  const activeHfTarget = engineToCatalogTarget(selectedEngineId);
  const hfBaseFraction = hfBaseProgress ? computeDownloadFraction(hfBaseProgress) : null;

  const renderHfBaseWeightsBar = () => {
    if (!activeHfTarget || baseModelPath.trim()) return null;
    const matchesActiveTarget =
      hfBaseItem?.backend === activeHfTarget.backend &&
      hfBaseItem?.configuredReference === activeHfTarget.modelPath;
    const ready = matchesActiveTarget && Boolean(hfBaseItem?.hfCacheDownloaded);
    const isDownloading = Boolean(hfBaseJobId);
    return (
      <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-2 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.hfBaseWeightsLabel')}:
            </span>
            <code className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg)] text-[var(--fg)] truncate max-w-[260px]">
              {activeHfTarget.hfRepo}
            </code>
            {hfBaseLoading ? (
              <Loader2 size={12} className="animate-spin text-[var(--fg-dim)]" />
            ) : ready ? (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full font-medium tabular-nums"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--c-working) 15%, transparent)',
                  color: 'var(--c-working)',
                }}
              >
                {t('voiceTraining.hfBaseReady', {
                  size: formatModelBytes(matchesActiveTarget ? hfBaseItem?.hfCacheSizeBytes : null),
                })}
              </span>
            ) : (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full font-medium"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--c-processing) 15%, transparent)',
                  color: 'var(--c-processing)',
                }}
              >
                {t('voiceTraining.hfBaseMissing')}
              </span>
            )}
          </div>
          {isDownloading ? (
            <button
              type="button"
              onClick={() => void handleCancelHfBaseDownload()}
              className="btn-secondary inline-flex items-center gap-1 text-[10px] !py-1 !px-2 text-[var(--c-errored)]"
            >
              <X size={11} />
              {t('modelCenter.cancel')}
            </button>
          ) : !ready ? (
            <button
              type="button"
              disabled={oneClickBusy || hfBaseLoading}
              onClick={() => void handleManualHfBaseDownload()}
              className="btn-secondary inline-flex items-center gap-1 text-[10px] !py-1 !px-2"
            >
              <Download size={11} />
              {t('voiceTraining.hfBaseDownloadBtn')}
            </button>
          ) : null}
        </div>
        {isDownloading && (
          <div className="space-y-1">
            <div className="flex flex-wrap justify-between gap-2 text-[10px] text-[var(--fg-dim)]">
              <span className="truncate">{hfBaseProgress?.currentFile || activeHfTarget.hfRepo}</span>
              <span>
                {hfBaseFraction !== null
                  ? `${Math.round(hfBaseFraction * 100)}%`
                  : t('modelCenter.preparing')}
                {hfBaseProgress ? ` · ${formatModelBytes(hfBaseProgress.downloadedBytes)}` : ''}
                {hfBaseProgress?.totalBytes ? ` / ${formatModelBytes(hfBaseProgress.totalBytes)}` : ''}
                {hfBaseProgress?.etaSeconds ? ` · ETA ${formatDownloadEta(hfBaseProgress.etaSeconds)}` : ''}
              </span>
            </div>
            <ProgressBar variant="bar" percent={hfBaseFraction !== null ? hfBaseFraction * 100 : 12} />
          </div>
        )}
      </div>
    );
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
      setTrainStatus((prev) => {
        const next: VoiceTrainingStatus = {
          ...prev,
          state: ev.payload.state,
          step: ev.payload.step ?? prev.step,
          totalSteps: ev.payload.totalSteps ?? prev.totalSteps,
          epoch: ev.payload.epoch ?? prev.epoch,
          loss: ev.payload.loss ?? prev.loss,
          diffLoss: ev.payload.diffLoss ?? prev.diffLoss,
          valLoss: ev.payload.valLoss ?? prev.valLoss,
          logIntervalSec: ev.payload.logIntervalSec ?? prev.logIntervalSec,
          etaSec: ev.payload.etaSec ?? prev.etaSec,
          logTail: [...prev.logTail.slice(-79), ev.payload.message],
        };
        trainStatusRef.current = next;
        return next;
      });
    }).then((u) => unlisteners.push(u));

    // Native Tauri drag-and-drop for 1 file, multiple files, or whole folders.
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      let cancelled = false;
      void import('@tauri-apps/api/webviewWindow')
        .then(({ getCurrentWebviewWindow }) =>
          getCurrentWebviewWindow().onDragDropEvent((event) => {
            if (cancelled) return;
            const payload = event.payload;
            if (payload.type === 'enter' || payload.type === 'over') {
              setIsDragOver(true);
            } else if (payload.type === 'leave') {
              setIsDragOver(false);
            } else if (payload.type === 'drop') {
              setIsDragOver(false);
              if (payload.paths.length > 0) {
                setSelectedPaths((prev) => Array.from(new Set([...prev, ...payload.paths])));
                if (payload.paths.length === 1) {
                  setInputDir((cur) => cur || payload.paths[0]);
                }
              }
            }
          })
        )
        .then((fn) => {
          if (cancelled) fn();
          else unlisteners.push(fn);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
        stopClipPreview();
        stopQaAudio();
        for (const fn of unlisteners) fn();
      };
    }

    return () => {
      stopClipPreview();
      stopQaAudio();
      for (const fn of unlisteners) fn();
    };
  }, [stopClipPreview]);

  useEffect(() => {
    trainStatusRef.current = trainStatus;
  }, [trainStatus]);

  useEffect(() => {
    void api
      .voiceTrainingGetEnvStatus(selectedEngineId, torchProfile)
      .then(setEnvStatus)
      .catch((err) => logger.warn('VoiceTraining', 'Failed checking env status', err));
  }, [selectedEngineId, torchProfile]);

  const formatTorchProfileName = (id?: string | null) =>
    id === 'latest_cu132'
      ? t('voiceTraining.torchProfileLatest')
      : t('voiceTraining.torchProfileStable');

  const latestProfileInfo = envStatus?.availableRuntimeProfiles?.find(
    (p) => p.descriptor.id === 'latest_cu132'
  );
  const recommendedProfileId = envStatus?.hostRuntime?.recommendedProfile ?? 'stable_cu128';

  const activeEngine = engines.find((e) => e.id === selectedEngineId);
  const filteredEngines = engines.filter((eng) => {
    const cat = eng.category ?? 'tts';
    if (engineCategoryFilter !== 'all' && cat !== engineCategoryFilter) return false;
    if (!eng.commercialSafe && (commercialSafeMode || !showRestrictedEngines)) return false;
    return true;
  });
  const selectableEngines = engines.filter(
    (eng) => eng.commercialSafe || (!commercialSafeMode && showRestrictedEngines)
  );
  const isTtsEngine = (activeEngine?.category ?? 'tts') === 'tts';
  const canLaunchEngine = Boolean(
    activeEngine?.status === 'ready' || envStatus?.scriptExists || customScriptPath.trim()
  );
  const polishProfile = getPolishTrainingProfile(selectedEngineId);
  const polishParamWarnings = checkTrainingConfigWarnings(selectedEngineId, language, {
    epochs,
    learningRate,
    loraRank: preset === 'expressive' ? 64 : loraRank,
  });

  const handleApplyPolishPreset = () => {
    if (!polishProfile) return;
    const rec = polishProfile.recommended;
    setEpochs(rec.epochs);
    setLearningRate(rec.learningRate);
    setLoraRank(rec.loraRank);
    setLoraScale(rec.loraScale);
    setActivateScale(rec.loraScale);
    if (preset === 'expressive' && rec.loraRank !== 64) {
      setPreset('balanced');
    }
    logger.info(
      'VoiceTraining',
      `Applied measured PL preset for ${selectedEngineId}: lr=${rec.learningRate} ep=${rec.epochs} r=${rec.loraRank} scale=${rec.loraScale}`
    );
  };

  const handleSelectEngine = (engineId: string) => {
    setSelectedEngineId(engineId);
    const eng = engines.find((e) => e.id === engineId);
    if (!eng) return;
    if (eng.recommendedLearningRate != null && eng.recommendedLearningRate > 0) {
      setLearningRate(eng.recommendedLearningRate);
    }
    if (eng.recommendedLoraScale != null && eng.recommendedLoraScale > 0) {
      setLoraScale(eng.recommendedLoraScale);
      setActivateScale(eng.recommendedLoraScale);
    }
    if (eng.mergeLoraFamily) {
      setMergeFamily(eng.mergeLoraFamily);
    }
  };

  const buildTrainingConfig = (): VoiceTrainingConfig => ({
    engineId: selectedEngineId,
    runName: runName.trim() || 'character_voice',
    datasetDir: datasetDir.trim(),
    outputDir: outputDir.trim(),
    baseModelPath: baseModelPath.trim() || null,
    preset,
    epochs,
    learningRate,
    loraRank: preset === 'expressive' ? 64 : loraRank,
    loraAlpha: preset === 'expressive' ? 64 : loraRank,
    batchSize: preset === 'low_vram' ? 1 : 2,
    gradAccumSteps: preset === 'low_vram' ? 16 : 8,
    validInterval: 250,
    saveInterval: 250,
    defaultLoraScale: loraScale,
    voiceRightsConfirmed,
    trainScriptPath: customScriptPath.trim() || null,
    torchProfile,
    commercialSafeMode,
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
        inputPaths: selectedPaths.length > 0 ? selectedPaths : undefined,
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
        speakerModel,
        stripBracketTags: false,
        commercialSafeMode,
      });
      setDatasetReport(report);
      if (!referenceAudioPath.trim() && report.bestReferencePath) {
        setReferenceAudioPath(report.bestReferencePath);
      }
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
      const probe = await api.voiceTrainingInstallEnv(selectedEngineId, torchProfile);
      setLastProbe(probe);
      const updated = await api.voiceTrainingGetEnvStatus(selectedEngineId, torchProfile);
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
      const probe = await api.voiceTrainingProbeCuda(selectedEngineId, torchProfile);
      setLastProbe(probe);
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
        family: mergeFamily,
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
        modelId: engineToRuntimeModelId(selectedEngineId),
        language,
        referenceAudioPath: referenceAudioPath.trim() || null,
        loraScales: selectedEngineId.startsWith('qwen3-tts')
          ? [0.25, 0.3, 0.35]
          : [0.5, 0.75, 1.0],
        asrModel,
        speakerModel,
        maxAdapters: 3,
        includeBaseline,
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
        model: engineToProfileModelId(selectedEngineId),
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

  const handlePickFiles = async () => {
    try {
      const picked = await openFileDialog({
        multiple: true,
        directory: false,
        filters: [
          { name: 'Audio', extensions: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'opus'] },
        ],
      });
      if (!picked) return;
      const list = Array.isArray(picked) ? picked : [picked];
      setSelectedPaths((prev) => Array.from(new Set([...prev, ...list])));
    } catch (err) {
      logger.warn('VoiceTraining', 'File selection failed', err);
    }
  };

  const handlePickFolder = async () => {
    try {
      const picked = await openFileDialog({ multiple: false, directory: true });
      if (typeof picked !== 'string' || !picked.trim()) return;
      setInputDir(picked);
      setSelectedPaths([picked]);
    } catch (err) {
      logger.warn('VoiceTraining', 'Folder selection failed', err);
    }
  };

  const handleRunOneClickPipeline = async () => {
    const sources = selectedPaths.length > 0 ? selectedPaths : inputDir.trim() ? [inputDir.trim()] : [];
    if (sources.length === 0 || !voiceRightsConfirmed) return;

    const safeRunName = (runName.trim() || 'character_voice').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const resolvedDatasetDir =
      datasetDir.trim() || joinChildPath(parentDirOf(sources[0]), `visiglot_lora_${safeRunName}`);
    const resolvedOutputDir = outputDir.trim() || joinChildPath(resolvedDatasetDir, 'lora_out');

    setDatasetDir(resolvedDatasetDir);
    setOutputDir(resolvedOutputDir);
    if (!profileName.trim()) setProfileName(runName.trim() || 'Character LoRA');

    setOneClickBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setFailedStageLabel(null);

    let currentStageLabel = t('voiceTraining.pipelineStageDataset');
    try {
      // Stage 1: Prepare dataset & auto-select best reference clip
      setPipelineStage('dataset');
      setDatasetProgress({
        stage: 'starting',
        fileIndex: 0,
        totalFiles: sources.length,
        keptClips: 0,
        candidateSegments: 0,
        percent: 0,
        message: '...',
      });
      const report = await api.voiceTrainingPrepareDataset({
        inputDir: inputDir.trim() || parentDirOf(sources[0]),
        inputPaths: sources,
        outputDir: resolvedDatasetDir,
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
        speakerModel,
        stripBracketTags: false,
        commercialSafeMode,
      });
      setDatasetReport(report);
      const bestRef = referenceAudioPath.trim() || report.bestReferencePath || '';
      if (bestRef) setReferenceAudioPath(bestRef);

      // Stage 2: Check / install isolated environment automatically if missing
      currentStageLabel = t('voiceTraining.pipelineStageEnv');
      setPipelineStage('env');
      const statusNow = await api.voiceTrainingGetEnvStatus(selectedEngineId, torchProfile);
      setEnvStatus(statusNow);
      let activePreset = preset;
      if (
        !statusNow.uvAvailable ||
        !statusNow.venvReady ||
        (!statusNow.scriptExists && !customScriptPath.trim())
      ) {
        const probe = await api.voiceTrainingInstallEnv(selectedEngineId, torchProfile);
        setLastProbe(probe);
        const refreshed = await api.voiceTrainingGetEnvStatus(selectedEngineId, torchProfile);
        setEnvStatus({
          ...refreshed,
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
          activePreset = probe.recommendedPreset;
          setPreset(probe.recommendedPreset);
        }
      }

      // Stage 2b: Auto-download raw HF safetensors training weights if missing
      if (!baseModelPath.trim() && engineToCatalogTarget(selectedEngineId)) {
        const latestInv = await refreshHfBaseStatus(selectedEngineId);
        if (!latestInv?.hfCacheDownloaded) {
          currentStageLabel = t('voiceTraining.hfBaseWeightsLabel');
          await downloadHfBaseWeights(selectedEngineId);
        }
      }

      // Stage 3: Launch training & await completion
      currentStageLabel = t('voiceTraining.pipelineStageTrain');
      setPipelineStage('train');
      const startStatus = await api.voiceTrainingStart({
        engineId: selectedEngineId,
        runName: runName.trim() || 'character_voice',
        datasetDir: resolvedDatasetDir,
        outputDir: resolvedOutputDir,
        baseModelPath: baseModelPath.trim() || null,
        preset: activePreset,
        epochs,
        learningRate,
        loraRank: activePreset === 'expressive' ? 64 : loraRank,
        loraAlpha: activePreset === 'expressive' ? 64 : loraRank,
        batchSize: activePreset === 'low_vram' ? 1 : 2,
        gradAccumSteps: activePreset === 'low_vram' ? 16 : 8,
        validInterval: 250,
        saveInterval: 250,
        defaultLoraScale: loraScale,
        voiceRightsConfirmed: true,
        trainScriptPath: customScriptPath.trim() || null,
        torchProfile,
        commercialSafeMode,
      });
      setTrainStatus(startStatus);

      let finalStatus = startStatus;
      while (finalStatus.state === 'running' || finalStatus.state === 'preparing') {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        finalStatus = await api.voiceTrainingGetStatus();
        setTrainStatus(finalStatus);
      }
      if (finalStatus.state !== 'completed') {
        throw new Error(finalStatus.lastError || `Training ended with state: ${finalStatus.state}`);
      }

      // Stage 4: Automated QA Sweep (+ zero-shot baseline comparison) — TTS engines only
      if (isTtsEngine) {
        currentStageLabel = t('voiceTraining.pipelineStageQa');
        setPipelineStage('qa');
        const results = await api.voiceTrainingRunQaSweep({
          outputDir: resolvedOutputDir,
          modelId: engineToRuntimeModelId(selectedEngineId),
          language,
          referenceAudioPath: bestRef || null,
          loraScales: selectedEngineId.startsWith('qwen3-tts')
            ? [0.25, 0.3, 0.35]
            : [0.5, 0.75, 1.0],
          asrModel,
          speakerModel,
          maxAdapters: 3,
          includeBaseline,
        });
        setQaResults(results);
        const topLora = results.find((r) => r.score.loraPath);
        if (topLora) {
          setLoraPath(topLora.score.loraPath);
          setActivateScale(topLora.score.loraScale);
        }
      }
      setPipelineStage('done');
      setInfoMsg(
        t('voiceTraining.datasetReady', {
          clips: report.keptClips,
          minutes: (report.totalDurationSec / 60).toFixed(1),
        })
      );
    } catch (err) {
      logger.error('VoiceTraining', 'One-click pipeline failed', err);
      setPipelineStage('error');
      setFailedStageLabel(currentStageLabel);
      setErrorMsg(String(err));
    } finally {
      setOneClickBusy(false);
    }
  };

  const progressPct =
    trainStatus.step && trainStatus.totalSteps && trainStatus.totalSteps > 0
      ? Math.min(100, Math.round((trainStatus.step / trainStatus.totalSteps) * 100))
      : 0;
  const etaDisplay = formatEta(trainStatus.etaSec);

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
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] pb-2">
        {(
          [
            { id: 'oneclick', icon: Wand2, label: t('voiceTraining.modeOneClick') },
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

      {envStatus?.audiocppInstalled &&
        envStatus.audiocppVersion &&
        envStatus.audiocppSupportsCuration === false && (
          <div className="px-3 py-2 rounded-md border border-[var(--c-processing)]/40 bg-[var(--c-processing)]/10 text-[var(--fg)] text-[11px]">
            {t('voiceTraining.audiocppOutdatedWarning', {
              version: envStatus.audiocppVersion,
            })}
          </div>
        )}

      {errorMsg && (
        <div className="px-3 py-2 rounded-md border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[var(--c-errored)] space-y-1">
          {failedStageLabel ? (
            <>
              <div className="font-medium">
                {t('voiceTraining.friendlyErrorHint', { stage: failedStageLabel })}
              </div>
              <details className="text-[11px] opacity-90">
                <summary className="cursor-pointer select-none">
                  {t('voiceTraining.toggleTechLogs')}
                </summary>
                <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[10px]">
                  {errorMsg}
                </pre>
              </details>
            </>
          ) : (
            errorMsg
          )}
        </div>
      )}
      {infoMsg && (
        <div className="px-3 py-2 rounded-md border border-[var(--c-working)]/40 bg-[var(--c-working)]/10 text-[var(--c-working)]">
          {infoMsg}
        </div>
      )}

      {tab === 'oneclick' && (
        <div className="space-y-3">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.oneClickTitle')}
            </div>
            <p className="text-[var(--fg-dim)]">{t('voiceTraining.oneClickDesc')}</p>
          </div>

          <div
            className={`rounded-xl border-2 border-dashed p-4 text-center space-y-2.5 transition-colors ${
              isDragOver
                ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                : 'border-[var(--border-strong)] bg-[var(--control-bg)]/40'
            }`}
          >
            <Upload size={22} className="mx-auto text-[var(--accent)]" />
            <div className="font-semibold text-[var(--fg-heading)]">
              {t('voiceTraining.dropZoneTitle')}
            </div>
            <div className="text-[11px] text-[var(--fg-dim)]">
              {t('voiceTraining.dropZoneHint')}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={oneClickBusy}
                onClick={() => void handlePickFiles()}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs"
              >
                <Upload size={12} />
                <span>{t('voiceTraining.pickFilesBtn')}</span>
              </button>
              <button
                type="button"
                disabled={oneClickBusy}
                onClick={() => void handlePickFolder()}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs"
              >
                <FolderOpen size={12} />
                <span>{t('voiceTraining.pickFolderBtn')}</span>
              </button>
              {selectedPaths.length > 0 && (
                <button
                  type="button"
                  disabled={oneClickBusy}
                  onClick={() => {
                    setSelectedPaths([]);
                    setInputDir('');
                  }}
                  className="btn-secondary text-xs text-[var(--c-errored)]"
                >
                  {t('voiceTraining.clearSelectionBtn')}
                </button>
              )}
            </div>
            {(selectedPaths.length > 0 || inputDir.trim()) && (
              <div className="text-[11px] font-mono text-[var(--c-working)] pt-1">
                {t('voiceTraining.selectedSourcesCount', {
                  count: selectedPaths.length > 0 ? selectedPaths.length : 1,
                })}
                {' · '}
                {baseNameOf(selectedPaths[0] || inputDir)}
                {selectedPaths.length > 1 ? ` +${selectedPaths.length - 1}` : ''}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.engineSelectLabel')}
              </span>
              <select
                value={selectedEngineId}
                onChange={(e) => handleSelectEngine(e.target.value)}
                className="form-input text-xs w-full"
              >
                {selectableEngines.map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.label}
                  </option>
                ))}
              </select>
            </label>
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
                {t('voiceTraining.speakerModelLabel')}
              </span>
              <select
                value={speakerModel}
                onChange={(e) => setSpeakerModel(e.target.value)}
                className="form-input text-xs w-full"
              >
                <option value="wespeaker-resnet34-lm">
                  {t('voiceTraining.speakerModelWespeaker')}
                </option>
                {!commercialSafeMode && (
                  <option value="redimnet2-plus-lmft">
                    {t('voiceTraining.speakerModelRedimnet')}
                  </option>
                )}
              </select>
            </label>
          </div>
          {!isTtsEngine && (
            <div className="px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)]/40 text-[11px] text-[var(--fg-dim)]">
              {t('voiceTraining.nonTtsQaNotice')}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.autoDatasetDirHint')}
              </span>
              <PathInput
                mode="directory"
                value={datasetDir}
                onChange={setDatasetDir}
                placeholder="D:\Visiglot\lora_out"
                dialogTitle={t('voiceTraining.outputDirLabel')}
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="flex items-center justify-between gap-2 text-[11px]">
                <span>{t('voiceTraining.includeBaselineLabel')}</span>
                <Switch checked={includeBaseline} onChange={setIncludeBaseline} />
              </label>
              <div className="text-[10px] text-[var(--fg-dim)]">
                {t('voiceTraining.checkpointRetentionNote')}
              </div>
            </div>
          </div>

          {renderHfBaseWeightsBar()}

          <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.torchProfileLabel')}
              </span>
              <select
                value={torchProfile}
                onChange={(e) => {
                  setTorchProfile(e.target.value as TorchRuntimeProfileChoice);
                  setLastProbe(null);
                }}
                disabled={oneClickBusy}
                className="form-input text-[11px] min-w-[240px]"
              >
                <option value="auto">
                  {t('voiceTraining.torchProfileAuto', {
                    profile: formatTorchProfileName(recommendedProfileId),
                  })}
                </option>
                <option value="stable_cu128">{t('voiceTraining.torchProfileStable')}</option>
                <option value="latest_cu132">
                  {t('voiceTraining.torchProfileLatest')}
                  {latestProfileInfo && !latestProfileInfo.compatibleWithHost
                    ? ` (${t('voiceTraining.torchProfileIncompatible', {
                        minCuda: latestProfileInfo.descriptor.minCudaVersion,
                        cuda: envStatus?.hostRuntime?.maxCudaVersion ?? 'N/A',
                      })})`
                    : ''}
                </option>
              </select>
            </div>
            <div className="text-[10px] text-[var(--fg-dim)]">
              {envStatus?.hostRuntime?.driverVersion && envStatus.hostRuntime.maxCudaVersion
                ? t('voiceTraining.torchProfileHint', {
                    driver: envStatus.hostRuntime.driverVersion,
                    cuda: envStatus.hostRuntime.maxCudaVersion,
                    profile: formatTorchProfileName(recommendedProfileId),
                  })
                : t('voiceTraining.torchProfileNoGpuHint')}
            </div>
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
              disabled={
                oneClickBusy ||
                !voiceRightsConfirmed ||
                (selectedPaths.length === 0 && !inputDir.trim()) ||
                !canLaunchEngine
              }
              onClick={() => void handleRunOneClickPipeline()}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs disabled:opacity-50"
            >
              {oneClickBusy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Wand2 size={14} />
              )}
              <span>
                {oneClickBusy
                  ? t('voiceTraining.oneClickRunningBtn')
                  : t('voiceTraining.oneClickStartBtn')}
              </span>
            </button>
            {oneClickBusy && pipelineStage === 'train' && (
              <button
                type="button"
                onClick={() => void handleStopTraining()}
                className="btn-secondary inline-flex items-center gap-1.5 text-xs text-[var(--c-errored)]"
              >
                <Square size={12} />
                <span>{t('voiceTraining.stopBtn')}</span>
              </button>
            )}
            {etaDisplay && (pipelineStage === 'train' || trainStatus.state === 'running') && (
              <span className="text-[11px] font-mono text-[var(--fg-dim)]">
                {t('voiceTraining.etaLabel', { eta: etaDisplay })}
              </span>
            )}
          </div>

          {pipelineStage !== 'idle' && (
            <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] space-y-2">
              <div className="grid grid-cols-5 gap-1.5 text-[10px]">
                {(
                  [
                    { id: 'dataset', label: t('voiceTraining.pipelineStageDataset') },
                    { id: 'env', label: t('voiceTraining.pipelineStageEnv') },
                    { id: 'train', label: t('voiceTraining.pipelineStageTrain') },
                    { id: 'qa', label: t('voiceTraining.pipelineStageQa') },
                    { id: 'done', label: t('voiceTraining.pipelineStageTop3') },
                  ] as const
                ).map((step, idx) => {
                  const order: PipelineStage[] = ['dataset', 'env', 'train', 'qa', 'done'];
                  const curIdx = order.indexOf(pipelineStage);
                  const isDone = pipelineStage === 'done' || (curIdx > idx && curIdx !== -1);
                  const isActive = step.id === pipelineStage;
                  return (
                    <div
                      key={step.id}
                      className={`px-2 py-1 rounded text-center font-medium truncate border ${
                        isDone
                          ? 'border-[var(--c-working)]/40 bg-[var(--c-working)]/15 text-[var(--c-working)]'
                          : isActive
                            ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)]'
                      }`}
                    >
                      {step.label}
                    </div>
                  );
                })}
              </div>
              {pipelineStage === 'dataset' && datasetProgress && (
                <ProgressBar percent={datasetProgress.percent} variant="bar" />
              )}
              {pipelineStage === 'env' && setupProgress && (
                <ProgressBar percent={setupProgress.percent} variant="bar" />
              )}
              {pipelineStage === 'train' && (
                <ProgressBar percent={progressPct} variant="bar" />
              )}
              {datasetReport?.bestReferencePath && (
                <div className="text-[11px] font-mono text-[var(--fg-dim)] truncate">
                  {t('voiceTraining.autoRefSelected', {
                    name: baseNameOf(datasetReport.bestReferencePath),
                  })}
                </div>
              )}
              <details className="text-[10px]">
                <summary className="cursor-pointer text-[var(--fg-dim)] select-none">
                  {t('voiceTraining.toggleTechLogs')}
                </summary>
                <pre className="mt-1 max-h-28 overflow-auto font-mono text-[var(--fg-dim)] bg-[var(--control-bg)] p-2 rounded">
                  {trainStatus.logTail.slice(-14).join('\n') || datasetProgress?.message || ''}
                </pre>
              </details>
            </div>
          )}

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
                      {!cand.score.loraPath && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--control-bg)] text-[var(--fg-dim)]">
                          {t('voiceTraining.baselineBadge')}
                        </span>
                      )}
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
                    {cand.score.loraPath && (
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
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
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
            <label className="space-y-1">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.speakerModelLabel')}
              </span>
              <select
                value={speakerModel}
                onChange={(e) => setSpeakerModel(e.target.value)}
                className="form-input text-xs w-full"
              >
                <option value="wespeaker-resnet34-lm">
                  {t('voiceTraining.speakerModelWespeaker')}
                </option>
                {!commercialSafeMode && (
                  <option value="redimnet2-plus-lmft">
                    {t('voiceTraining.speakerModelRedimnet')}
                  </option>
                )}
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
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--fg-heading)]">
                    {t('voiceTraining.engineLabel')}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                    ({t('voiceTraining.enginesCountLabel', { count: filteredEngines.length })})
                  </span>
                </div>
                {envStatus?.engineDir && (
                  <span className="text-[10px] font-mono text-[var(--fg-dim)] truncate max-w-[60%]">
                    {t('voiceTraining.isolatedVenvHint', { engine: selectedEngineId })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'all', label: t('voiceTraining.categoryAll') },
                      { id: 'tts', label: t('voiceTraining.categoryTts') },
                      { id: 'asr', label: t('voiceTraining.categoryAsr') },
                      { id: 'music', label: t('voiceTraining.categoryMusic') },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setEngineCategoryFilter(cat.id)}
                      className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                        engineCategoryFilter === cat.id
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)] font-medium'
                          : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                {!commercialSafeMode && (
                  <label className="flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)]">
                    <Switch
                      checked={showRestrictedEngines}
                      onChange={setShowRestrictedEngines}
                    />
                    <span>{t('voiceTraining.showNcToggle')}</span>
                  </label>
                )}
              </div>
              {commercialSafeMode && (
                <div className="text-[10px] text-[var(--fg-dim)]">
                  {t('voiceTraining.commercialFilterHint')}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 max-h-60 overflow-auto pe-1">
                {filteredEngines.map((eng) => {
                  const selected = eng.id === selectedEngineId;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => handleSelectEngine(eng.id)}
                      className={`text-left p-2 rounded-lg border transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                          : 'border-[var(--border)] bg-[var(--control-bg)]/40 hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-[var(--fg-heading)] truncate">
                          {eng.id}
                        </span>
                        <span className="text-[9px] font-mono uppercase text-[var(--fg-dim)]">
                          {eng.category ?? 'tts'}
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--fg-dim)] truncate">
                        {eng.license} · {eng.sampleRate} Hz · ≥{eng.minVramGb} GB
                      </div>
                      <div className="flex flex-wrap items-center gap-1 mt-1 text-[9px] font-mono">
                        <span
                          className={`px-1 rounded ${
                            eng.status === 'ready'
                              ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                              : 'bg-[var(--c-processing)]/15 text-[var(--c-processing)]'
                          }`}
                        >
                          {eng.status}
                        </span>
                        <span
                          className={`px-1 rounded ${
                            eng.commercialSafe
                              ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                              : 'bg-[var(--c-errored)]/15 text-[var(--c-errored)]'
                          }`}
                        >
                          {eng.commercialSafe
                            ? t('voiceTraining.commercialSafeBadge')
                            : t('voiceTraining.nonCommercialBadge')}
                        </span>
                        {eng.supportsInAppInstall && (
                          <span className="px-1 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            {t('voiceTraining.autoInstallBadge')}
                          </span>
                        )}
                        {eng.runtimeLoraSupported && (
                          <span className="px-1 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                            GGUF LoRA
                          </span>
                        )}
                        <span
                          className={`px-1 rounded ${
                            eng.supportsPolishNative
                              ? 'bg-[var(--c-working)]/15 text-[var(--c-working)]'
                              : 'bg-[var(--c-errored)]/10 text-[var(--fg-dim)]'
                          }`}
                        >
                          {eng.supportsPolishNative
                            ? t('voiceTraining.polishNativeBadge')
                            : t('voiceTraining.noPolishNativeBadge')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {activeEngine?.notes && (
                <div className="px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--control-bg)]/40 text-[10px] text-[var(--fg-dim)]">
                  {activeEngine.notes}
                </div>
              )}
              {envStatus?.sidecarDir && (
                <div className="text-[10px] font-mono text-[var(--fg-dim)] truncate">
                  {t('voiceTraining.sidecarDirLabel')}: {envStatus.sidecarDir}
                </div>
              )}
            </div>
          )}

          <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.torchProfileLabel')}
              </span>
              <select
                value={torchProfile}
                onChange={(e) => {
                  setTorchProfile(e.target.value as TorchRuntimeProfileChoice);
                  setLastProbe(null);
                }}
                disabled={setupBusy}
                className="form-input text-[11px] min-w-[240px]"
              >
                <option value="auto">
                  {t('voiceTraining.torchProfileAuto', {
                    profile: formatTorchProfileName(recommendedProfileId),
                  })}
                </option>
                <option value="stable_cu128">{t('voiceTraining.torchProfileStable')}</option>
                <option value="latest_cu132">
                  {t('voiceTraining.torchProfileLatest')}
                  {latestProfileInfo && !latestProfileInfo.compatibleWithHost
                    ? ` (${t('voiceTraining.torchProfileIncompatible', {
                        minCuda: latestProfileInfo.descriptor.minCudaVersion,
                        cuda: envStatus?.hostRuntime?.maxCudaVersion ?? 'N/A',
                      })})`
                    : ''}
                </option>
              </select>
            </div>
            <div className="text-[10px] text-[var(--fg-dim)]">
              {envStatus?.hostRuntime?.driverVersion && envStatus.hostRuntime.maxCudaVersion
                ? t('voiceTraining.torchProfileHint', {
                    driver: envStatus.hostRuntime.driverVersion,
                    cuda: envStatus.hostRuntime.maxCudaVersion,
                    profile: formatTorchProfileName(recommendedProfileId),
                  })
                : t('voiceTraining.torchProfileNoGpuHint')}
            </div>
            {envStatus?.torchRuntimeDir && (
              <div className="text-[10px] font-mono text-[var(--fg-dim)] truncate">
                {t('voiceTraining.sharedRuntimeDirLabel')}: {envStatus.torchRuntimeDir}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.uvAvailable ? t('voiceTraining.uvReady') : t('voiceTraining.uvMissing')}
            </span>
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.torchRuntimeReady
                ? t('voiceTraining.runtimeReadyBadge')
                : t('voiceTraining.runtimeMissingBadge')}
            </span>
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.compatShimReady
                ? t('voiceTraining.compatShimReady')
                : t('voiceTraining.compatShimMissing')}
            </span>
            <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
              {envStatus?.scriptExists
                ? t('voiceTraining.scriptReady')
                : t('voiceTraining.scriptMissing')}
            </span>
            {lastProbe?.torchVersion && (
              <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)] font-mono">
                {`torch ${lastProbe.torchVersion}`}
              </span>
            )}
            {lastProbe?.tritonAvailable !== null && lastProbe?.tritonAvailable !== undefined && (
              <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--control-bg)]">
                {lastProbe.tritonAvailable
                  ? t('voiceTraining.tritonReadyBadge')
                  : t('voiceTraining.tritonFallbackBadge')}
              </span>
            )}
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

          {polishProfile && (
            <div
              data-testid="voice-training-pl-advisor"
              className="p-2.5 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent)]/6 space-y-1.5 text-[11px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--fg-heading)]">
                  {t('voiceTraining.plAdvisorTitle')}
                </div>
                <button
                  type="button"
                  data-testid="voice-training-apply-pl-preset"
                  onClick={handleApplyPolishPreset}
                  className="btn-secondary !py-1 !px-2 text-[10.5px] cursor-pointer"
                >
                  {t('voiceTraining.plAdvisorApplyBtn')}
                </button>
              </div>
              <div className="text-[var(--fg)] font-mono text-[10.5px]">
                {t('voiceTraining.plAdvisorMeta', {
                  lr: polishProfile.recommended.learningRate,
                  epochs: polishProfile.recommended.epochs,
                  rank: polishProfile.recommended.loraRank,
                  scale: polishProfile.recommended.loraScale,
                  minHours: polishProfile.recommended.minHours,
                  recHours: polishProfile.recommended.recommendedHours,
                })}
              </div>
              <div className="text-[var(--c-new)] text-[10.5px]">
                {t(
                  polishProfile.scalingHelps === 'high'
                    ? 'voiceTraining.plScalingHigh'
                    : polishProfile.scalingHelps === 'moderate'
                      ? 'voiceTraining.plScalingModerate'
                      : polishProfile.scalingHelps === 'limited'
                        ? 'voiceTraining.plScalingLimited'
                        : 'voiceTraining.plScalingNone'
                )}
              </div>
              {polishProfile.measuredGain && (
                <div className="text-[var(--fg-dim)] font-mono text-[10px]">
                  {t('voiceTraining.plAdvisorDelta', {
                    from: polishProfile.measuredGain.fromWerPct.toFixed(1),
                    to: polishProfile.measuredGain.toWerPct.toFixed(1),
                    clips: polishProfile.measuredGain.clips,
                    steps: polishProfile.measuredGain.steps,
                    sim: polishProfile.measuredGain.bestSpkSimPct.toFixed(1),
                  })}
                </div>
              )}
              {polishProfile.pitfallKey && (
                <div className="text-[var(--c-awaiting_permission)] text-[10.5px]">
                  {t(
                    polishProfile.pitfallKey === 'qwen3EosLr'
                      ? 'voiceTraining.plPitfallQwen3EosLr'
                      : polishProfile.pitfallKey === 'chatterboxVocab'
                        ? 'voiceTraining.plPitfallChatterboxVocab'
                        : polishProfile.pitfallKey === 'cosyvoice3Steps'
                          ? 'voiceTraining.plPitfallCosyvoice3Steps'
                          : polishProfile.pitfallKey === 'voxcpm1Steps'
                            ? 'voiceTraining.plPitfallVoxcpm1Steps'
                            : polishProfile.pitfallKey === 'nonLatinJa'
                              ? 'voiceTraining.plPitfallNonLatinJa'
                              : polishProfile.pitfallKey === 'outettsLlamaOnly'
                                ? 'voiceTraining.plPitfallOutettsLlamaOnly'
                                : polishProfile.pitfallKey === 'vibevoiceLmOnly'
                                  ? 'voiceTraining.plPitfallVibevoiceLmOnly'
                                  : polishProfile.pitfallKey === 'f5SafetensorsVocos'
                                    ? 'voiceTraining.plPitfallF5SafetensorsVocos'
                                    : polishProfile.pitfallKey === 'fishS2Wqkv'
                                      ? 'voiceTraining.plPitfallFishS2Wqkv'
                                      : 'voiceTraining.plPitfallEnBaseOnly'
                  )}
                </div>
              )}
              {polishParamWarnings.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-[var(--border)]/50">
                  {polishParamWarnings.map((w) => (
                    <div
                      key={w.code}
                      className={`text-[10.5px] font-medium ${
                        w.severity === 'error'
                          ? 'text-[var(--c-errored)]'
                          : 'text-[var(--c-awaiting_permission)]'
                      }`}
                    >
                      {w.code === 'eosCollapseRisk'
                        ? t('voiceTraining.plWarnEosCollapseRisk', {
                            value: w.suggestedValue ?? '',
                          })
                        : w.code === 'undertrainedPl'
                          ? t('voiceTraining.plWarnUndertrainedPl', {
                              value: w.suggestedValue ?? '',
                            })
                          : w.code === 'lowRankPl'
                            ? t('voiceTraining.plWarnLowRankPl', {
                                value: w.suggestedValue ?? '',
                              })
                            : t('voiceTraining.plWarnWrongScriptTokenizer')}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.epochsLabel')}
              </span>
              <input
                type="number"
                min={1}
                max={10}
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
                {t('voiceTraining.learningRateLabel')}
              </span>
              <input
                type="text"
                value={String(learningRate)}
                onChange={(e) => {
                  const parsed = Number(e.target.value);
                  if (Number.isFinite(parsed) && parsed > 0) setLearningRate(parsed);
                }}
                className="form-input text-xs w-full font-mono"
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

          {renderHfBaseWeightsBar()}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.baseModelPathLabel')}
              </span>
              <input
                type="text"
                value={baseModelPath}
                onChange={(e) => setBaseModelPath(e.target.value)}
                placeholder="openbmb/VoxCPM2"
                className="form-input text-xs w-full font-mono"
              />
            </label>
            <div className="space-y-1">
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('voiceTraining.customScriptPathLabel')}
              </span>
              <PathInput
                mode="file"
                value={customScriptPath}
                onChange={setCustomScriptPath}
                placeholder={t('voiceTraining.customScriptPathPlaceholder')}
                dialogTitle={t('voiceTraining.customScriptPathLabel')}
              />
            </div>
          </div>

          {renderHfBaseWeightsBar()}

          <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/40 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--fg-heading)]">
                {t('voiceTraining.torchProfileLabel')}
              </span>
              <select
                value={torchProfile}
                onChange={(e) => {
                  setTorchProfile(e.target.value as TorchRuntimeProfileChoice);
                  setLastProbe(null);
                }}
                disabled={oneClickBusy}
                className="form-input text-[11px] min-w-[240px]"
              >
                <option value="auto">
                  {t('voiceTraining.torchProfileAuto', {
                    profile: formatTorchProfileName(recommendedProfileId),
                  })}
                </option>
                <option value="stable_cu128">{t('voiceTraining.torchProfileStable')}</option>
                <option value="latest_cu132">
                  {t('voiceTraining.torchProfileLatest')}
                  {latestProfileInfo && !latestProfileInfo.compatibleWithHost
                    ? ` (${t('voiceTraining.torchProfileIncompatible', {
                        minCuda: latestProfileInfo.descriptor.minCudaVersion,
                        cuda: envStatus?.hostRuntime?.maxCudaVersion ?? 'N/A',
                      })})`
                    : ''}
                </option>
              </select>
            </div>
            <div className="text-[10px] text-[var(--fg-dim)]">
              {envStatus?.hostRuntime?.driverVersion && envStatus.hostRuntime.maxCudaVersion
                ? t('voiceTraining.torchProfileHint', {
                    driver: envStatus.hostRuntime.driverVersion,
                    cuda: envStatus.hostRuntime.maxCudaVersion,
                    profile: formatTorchProfileName(recommendedProfileId),
                  })
                : t('voiceTraining.torchProfileNoGpuHint')}
            </div>
          </div>

          <label className="flex items-center gap-2 p-2 rounded border border-[var(--border)] bg-[var(--control-bg)]/40 cursor-pointer">
            <input
              type="checkbox"
              checked={voiceRightsConfirmed}
              onChange={(e) => setVoiceRightsConfirmed(e.target.checked)}
            />
            <span className="text-[11px]">{t('voiceTraining.rightsConfirm')}</span>
          </label>

          {activeEngine?.status === 'experimental' && !envStatus?.scriptExists && !customScriptPath.trim() && (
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
                  !canLaunchEngine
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
                  {etaDisplay ? ` · ${t('voiceTraining.etaLabel', { eta: etaDisplay })}` : ''}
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
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)]">
                  <Switch checked={includeBaseline} onChange={setIncludeBaseline} />
                  <span>{t('voiceTraining.includeBaselineLabel')}</span>
                </label>
                <button
                  type="button"
                  disabled={qaBusy || !outputDir.trim() || !isTtsEngine}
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
                        {!cand.score.loraPath && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--control-bg)] text-[var(--fg-dim)]">
                            {t('voiceTraining.baselineBadge')}
                          </span>
                        )}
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
                      {cand.score.loraPath && (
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
                      )}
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
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)]">
                    <span>{t('voiceTraining.mergeFamilyLabel')}</span>
                    <select
                      value={mergeFamily}
                      onChange={(e) => setMergeFamily(e.target.value)}
                      className="form-input text-xs font-mono"
                    >
                      {ALL_MERGE_FAMILIES.map((fam) => (
                        <option key={fam} value={fam}>
                          {fam}
                        </option>
                      ))}
                    </select>
                  </label>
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
                {activeEngine && !activeEngine.mergeLoraFamily && (
                  <div className="text-[10px] text-[var(--fg-dim)]">
                    {t('voiceTraining.mergeGgufUnsupportedNote')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
