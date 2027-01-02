import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  Filter,
  FolderOpen,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trophy,
  Upload,
  UserCheck,
  Volume2,
} from 'lucide-react';
import sharedCatalog from '../../../catalog.json';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { logger } from '../../services/logger';
import {
  EN_REFERENCE_BENCHMARK_SENTENCE,
  PL_BENCHMARK_SENTENCE,
  PL_DIALOGUE_BENCHMARK_SENTENCE,
} from '../../services/polishTtsBenchmarkData';
import {
  buildVoiceArenaExportJson,
  buildVoiceArenaModels,
  evaluateModeCompatibility,
  filterVoiceArenaModels,
  type CatalogModelLite,
  type ModeCompatibility,
  type VoiceArenaBlindVote,
  type VoiceArenaMode,
  type VoiceArenaModelEntry,
  type VoiceArenaRunResult,
} from '../../services/voiceArenaCatalog';
import {
  assessModelPolishReadiness,
  summarizePolishReadiness,
  type PolishMetricObservation,
  type PolishReadinessAssessment,
  type PolishReadinessTier,
} from '../../services/voicePolishAdvisor';
import {
  buildNestedShowcaseSections,
  defaultSortDirForKey,
  filterShowcaseSamples,
  formatDatasetSummary,
  getAvailableShowcaseLanguages,
  getAvailableShowcaseSentences,
  getAvailableShowcaseStages,
  getAvailableShowcaseVoices,
  resolveShowcaseLanguage,
  resolveShowcaseStage,
  resolveShowcaseTrack,
  resolveShowcaseVoiceLabel,
  sortNestedShowcaseGroups,
  sortShowcaseSamples,
  type RunnerSortKey,
  type ShowcaseGroupBy,
  type ShowcaseLoraTrack,
  type ShowcaseModelMeta,
  type ShowcaseSortDir,
  type ShowcaseSortKey,
  type ShowcaseStage,
  type ShowcaseViewLayout,
} from '../../services/voiceShowcaseGrouping';
import { VoiceShowcaseViews } from './VoiceShowcaseViews';
import { downloadTextFile, EmptyState, HelpTip, Switch } from '../../shared-ui';
import type {
  AppSettings,
  VoiceProfile,
  VoiceShowcaseManifest,
  VoiceShowcaseSample,
  VoiceTrainingEngineDescriptor,
} from '../../types';

export interface VoiceCloningArenaTabProps {
  settings: AppSettings;
  onUpdateSettings?: (settings: AppSettings) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenModelCenter?: () => void;
}

interface BlindCandidate {
  label: string;
  key: string;
  audioFile: string;
}

const AUDIO_EXTENSIONS = ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'opus'];

function extractCatalogModels(): CatalogModelLite[] {
  const buckets = (
    sharedCatalog as unknown as {
      models?: Record<string, Array<Omit<CatalogModelLite, 'backend'>>>;
    }
  ).models;
  if (!buckets) return [];
  const out: CatalogModelLite[] = [];
  for (const backend of ['voxcpm', 'audiocpp', 'fish-speech', 'dots-tts'] as const) {
    for (const item of buckets[backend] ?? []) {
      out.push({ ...item, backend });
    }
  }
  return out;
}

function formatDelta(
  a: number | null | undefined,
  b: number | null | undefined,
  unit: string,
  digits = 1
): string {
  if (typeof a !== 'number' || typeof b !== 'number') return '—';
  const d = b - a;
  const sign = d > 0 ? '+' : '';
  return `${sign}${d.toFixed(digits)}${unit}`;
}

function licenseBadgeTone(tier: VoiceArenaModelEntry['licenseTier']): string {
  if (tier === 'commercial-safe') {
    return 'text-[var(--fg-dim)]';
  }
  if (tier === 'non-commercial') {
    return 'text-rose-200 font-semibold';
  }
  return 'text-amber-200 font-semibold';
}

function shortLicense(license: string): string {
  const trimmed = license.trim();
  if (trimmed.length <= 26) return trimmed;
  if (/community/i.test(trimmed)) return 'Community';
  if (/research/i.test(trimmed)) return 'Research (NC)';
  return `${trimmed.slice(0, 23)}...`;
}

function showcaseStageBadgeClass(stage: ShowcaseStage): string {
  switch (stage) {
    case 'full':
      return 'border-[var(--c-new)]/45 bg-[var(--c-new)]/12 text-[var(--c-new)]';
    case 'pilot':
      return 'border-[var(--accent)]/45 bg-[var(--accent)]/12 text-[var(--accent)]';
    case 'smoke':
      return 'border-[var(--c-awaiting_permission)]/45 bg-[var(--c-awaiting_permission)]/10 text-[var(--c-awaiting_permission)]';
    case 'zero-shot':
      return 'border-[var(--c-working)]/45 bg-[var(--c-working)]/10 text-[var(--c-working)]';
    default:
      return 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)]';
  }
}

function showcaseTrackTextClass(track: ShowcaseLoraTrack): string {
  switch (track) {
    case 'lora-full':
      return 'text-[var(--c-new)]';
    case 'lora-pilot':
      return 'text-[var(--accent)]';
    case 'lora-smoke':
      return 'text-[var(--c-awaiting_permission)]';
    case 'clone':
      return 'text-[var(--c-working)]';
    default:
      return 'text-[var(--fg-dim)]';
  }
}

function showcaseWerToneClass(wer: number): string {
  if (wer <= 15) return 'text-[var(--c-new)]';
  if (wer <= 60) return 'text-[var(--c-awaiting_permission)]';
  return 'text-[var(--c-errored)]';
}

export const VoiceCloningArenaTab: React.FC<VoiceCloningArenaTabProps> = React.memo(
  ({ settings, onUpdateSettings, onShowToast, onOpenModelCenter }) => {
    const { t, i18n } = useTranslation();
    const isPolishUi = (i18n.language || '').toLowerCase().startsWith('pl');

    const [trainingEngines, setTrainingEngines] = useState<VoiceTrainingEngineDescriptor[]>([]);
    const [installedModels, setInstalledModels] = useState<string[]>([]);
    const [envRefreshing, setEnvRefreshing] = useState(false);

    // Step 1: Voice source & test script
    const [mode, setMode] = useState<VoiceArenaMode>('native');
    const [nativeVoiceName, setNativeVoiceName] = useState('default');
    const [selectedProfileId, setSelectedProfileId] = useState<string>(
      () => settings.tts.voice_profiles?.[0]?.id ?? ''
    );
    const [referenceAudioPath, setReferenceAudioPath] = useState('');
    const [referenceText, setReferenceText] = useState('');
    const [loraPath, setLoraPath] = useState('');
    const [loraScale, setLoraScale] = useState(0.75);
    const [stylePrompt, setStylePrompt] = useState('');
    const [showLoraRefDrawer, setShowLoraRefDrawer] = useState(false);
    const [showMeasureOptions, setShowMeasureOptions] = useState(false);

    // Test script & QA parameters
    const [language, setLanguage] = useState(() => (isPolishUi ? 'pl' : 'en'));
    const [promptText, setPromptText] = useState(() =>
      isPolishUi ? PL_BENCHMARK_SENTENCE : EN_REFERENCE_BENCHMARK_SENTENCE
    );
    const [seedText, setSeedText] = useState('42');
    const [verifyWithWhisper, setVerifyWithWhisper] = useState(false);
    const [measureSpeakerSimilarity, setMeasureSpeakerSimilarity] = useState(true);
    const [speakerModelId, setSpeakerModelId] = useState<
      'wespeaker-resnet34-lm' | 'redimnet2-plus-lmft'
    >('wespeaker-resnet34-lm');

    // Step 2: Model list filters & grouping
    const [scopeTab, setScopeTab] = useState<'tts' | 'all'>('tts');
    const [searchQuery, setSearchQuery] = useState('');
    const [showFilters, setShowFilters] = useState(false);
    const [commercialSafeOnly, setCommercialSafeOnly] = useState(
      Boolean(settings.ui?.commercial_safe_mode)
    );
    const [polishOnly, setPolishOnly] = useState(false);
    const [runtimeLoraOnly, setRuntimeLoraOnly] = useState(false);
    const [cloneOnly, setCloneOnly] = useState(false);
    const [polishTierFilter, setPolishTierFilter] = useState<PolishReadinessTier | null>(null);
    const [selectedKeys, setSelectedKeys] = useState<Set<string> | null>(null);
    const [expandNotInstalled, setExpandNotInstalled] = useState<boolean | null>(null);
    const [expandIncompatible, setExpandIncompatible] = useState(false);
    const [runnerSortBy, setRunnerSortBy] = useState<RunnerSortKey>('default');
    const [runnerSortDir, setRunnerSortDir] = useState<ShowcaseSortDir>('asc');
    const [showcaseSortBy, setShowcaseSortBy] = useState<ShowcaseSortKey>('default');
    const [showcaseSortDir, setShowcaseSortDir] = useState<ShowcaseSortDir>('asc');
    const [showcaseLayout, setShowcaseLayout] = useState<ShowcaseViewLayout>('table');

    // Runner state
    const [running, setRunning] = useState(false);
    const [activeModelKey, setActiveModelKey] = useState<string | null>(null);
    const [results, setResults] = useState<Record<string, VoiceArenaRunResult>>({});
    const cancelRef = useRef(false);

    // Pre-rendered showcase samples (loaded from user-selected folder with manifest.json)
    const savedShowcaseDir = useMemo(() => {
      const raw = settings.plugin_configs?.visiglot_voice_showcase?.dir;
      return typeof raw === 'string' ? raw.trim() : '';
    }, [settings.plugin_configs?.visiglot_voice_showcase?.dir]);
    const [showcaseManifest, setShowcaseManifest] = useState<VoiceShowcaseManifest | null>(null);
    const [showcaseLoading, setShowcaseLoading] = useState(false);
    const [showcaseError, setShowcaseError] = useState<string | null>(null);
    const [activeShowcaseSample, setActiveShowcaseSample] = useState<VoiceShowcaseSample | null>(
      null
    );
    const [showcaseGroupBy, setShowcaseGroupBy] = useState<ShowcaseGroupBy>('model');
    const [showcaseStageFilter, setShowcaseStageFilter] = useState<ShowcaseStage | null>(null);
    const [showcaseLanguageFilter, setShowcaseLanguageFilter] = useState<string | null>(null);
    const [showcaseVoiceFilter, setShowcaseVoiceFilter] = useState<string | null>(null);
    const [showcaseSentenceFilter, setShowcaseSentenceFilter] = useState<string | null>(null);
    const [sortMoreOpen, setSortMoreOpen] = useState(false);
    const sortMoreRef = useRef<HTMLDivElement | null>(null);
    const [arenaView, setArenaView] = useState<'showcase' | 'runner'>(() => {
      const raw = settings.plugin_configs?.visiglot_voice_showcase?.dir;
      return typeof raw === 'string' && raw.trim() ? 'showcase' : 'runner';
    });

    // Playback, A/B pin & Blind audition
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [playingId, setPlayingId] = useState<string | null>(null);
    const [pinAKey, setPinAKey] = useState<string | null>(null);
    const [pinBKey, setPinBKey] = useState<string | null>(null);
    const [blindRound, setBlindRound] = useState<BlindCandidate[] | null>(null);
    const [blindRevealed, setBlindRevealed] = useState(false);
    const [blindWinner, setBlindWinner] = useState<string | null>(null);
    const [blindVotes, setBlindVotes] = useState<VoiceArenaBlindVote[]>([]);

    const voiceProfiles: VoiceProfile[] = useMemo(
      () => settings.tts.voice_profiles ?? [],
      [settings.tts.voice_profiles]
    );

    const selectedProfile = useMemo(
      () => voiceProfiles.find((p) => p.id === selectedProfileId) ?? voiceProfiles[0] ?? null,
      [voiceProfiles, selectedProfileId]
    );

    const catalogModels = useMemo(() => extractCatalogModels(), []);

    const refreshEnvironment = useCallback(async () => {
      setEnvRefreshing(true);
      try {
        const [enginesRes, installedRes] = await Promise.allSettled([
          api.voiceTrainingListEngines(),
          api.listAudioCppModels(),
        ]);
        if (enginesRes.status === 'fulfilled' && Array.isArray(enginesRes.value)) {
          setTrainingEngines(enginesRes.value);
        }
        if (installedRes.status === 'fulfilled' && Array.isArray(installedRes.value)) {
          setInstalledModels(installedRes.value);
        }
      } catch (err) {
        logger.debug('VoiceArena', 'Environment scan unavailable', String(err));
      } finally {
        setEnvRefreshing(false);
      }
    }, []);

    useEffect(() => {
      let cancelled = false;
      Promise.allSettled([api.voiceTrainingListEngines(), api.listAudioCppModels()])
        .then(([enginesRes, installedRes]) => {
          if (cancelled) return;
          if (enginesRes.status === 'fulfilled' && Array.isArray(enginesRes.value)) {
            setTrainingEngines(enginesRes.value);
          }
          if (installedRes.status === 'fulfilled' && Array.isArray(installedRes.value)) {
            setInstalledModels(installedRes.value);
          }
        })
        .catch((err) => {
          logger.debug('VoiceArena', 'Initial environment scan unavailable', String(err));
        });
      return () => {
        cancelled = true;
      };
    }, []);

    useEffect(() => {
      if (!savedShowcaseDir) return;
      let cancelled = false;
      api
        .voiceTrainingLoadShowcaseManifest(savedShowcaseDir)
        .then((manifest) => {
          if (cancelled) return;
          setShowcaseManifest(manifest);
          setShowcaseError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setShowcaseManifest(null);
          setShowcaseError(String(err).slice(0, 140));
          logger.debug('VoiceArena', 'Showcase manifest unavailable', String(err));
        });
      return () => {
        cancelled = true;
      };
    }, [savedShowcaseDir]);

    const showcaseByModelKey = useMemo(() => {
      const map = new Map<string, VoiceShowcaseSample[]>();
      for (const s of showcaseManifest?.samples ?? []) {
        const list = map.get(s.modelKey) ?? [];
        list.push(s);
        map.set(s.modelKey, list);
      }
      for (const [k, list] of map.entries()) {
        map.set(k, sortShowcaseSamples(list));
      }
      return map;
    }, [showcaseManifest]);

    const availableShowcaseStages = useMemo(
      () => getAvailableShowcaseStages(showcaseManifest?.samples ?? []),
      [showcaseManifest]
    );

    const availableShowcaseLanguages = useMemo(
      () => getAvailableShowcaseLanguages(showcaseManifest?.samples ?? []),
      [showcaseManifest]
    );

    const availableShowcaseVoices = useMemo(
      () =>
        getAvailableShowcaseVoices(
          showcaseManifest?.samples ?? [],
          t('benchmarks.voiceArena.showcaseVoiceNativeFallback'),
          t('benchmarks.voiceArena.showcaseVoiceClonedFallback')
        ),
      [showcaseManifest, t]
    );

    useEffect(() => {
      if (!sortMoreOpen) return;
      const onMouseDown = (e: MouseEvent) => {
        if (sortMoreRef.current && !sortMoreRef.current.contains(e.target as Node)) {
          setSortMoreOpen(false);
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setSortMoreOpen(false);
      };
      document.addEventListener('mousedown', onMouseDown);
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('mousedown', onMouseDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, [sortMoreOpen]);

    const availableShowcaseSentences = useMemo(
      () => getAvailableShowcaseSentences(showcaseManifest?.samples ?? []),
      [showcaseManifest]
    );

    const hasActiveShowcaseFilter =
      showcaseStageFilter !== null ||
      showcaseLanguageFilter !== null ||
      showcaseVoiceFilter !== null ||
      showcaseSentenceFilter !== null;

    const hasActiveShowcaseControl = hasActiveShowcaseFilter || showcaseSortBy !== 'default';

    const handleToggleShowcaseSort = useCallback(
      (key: ShowcaseSortKey) => {
        if (key === 'default') {
          setShowcaseSortBy('default');
          setShowcaseSortDir('asc');
          return;
        }
        if (showcaseSortBy === key) {
          setShowcaseSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
          setShowcaseSortBy(key);
          setShowcaseSortDir(defaultSortDirForKey(key));
        }
      },
      [showcaseSortBy]
    );

    const handleResetShowcaseControls = useCallback(() => {
      setShowcaseStageFilter(null);
      setShowcaseLanguageFilter(null);
      setShowcaseVoiceFilter(null);
      setShowcaseSentenceFilter(null);
      setShowcaseSortBy('default');
      setShowcaseSortDir('asc');
      setSortMoreOpen(false);
    }, []);

    const handleToggleRunnerSort = useCallback(
      (key: RunnerSortKey) => {
        if (key === 'default') {
          setRunnerSortBy('default');
          setRunnerSortDir('asc');
          return;
        }
        if (runnerSortBy === key) {
          setRunnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
          setRunnerSortBy(key);
          setRunnerSortDir(defaultSortDirForKey(key));
        }
      },
      [runnerSortBy]
    );

    const filteredShowcaseSamples = useMemo(
      () =>
        filterShowcaseSamples(showcaseManifest?.samples ?? [], {
          stage: showcaseStageFilter,
          language: showcaseLanguageFilter,
          voiceGroup: showcaseVoiceFilter,
          sentenceId: showcaseSentenceFilter,
        }),
      [
        showcaseManifest,
        showcaseStageFilter,
        showcaseLanguageFilter,
        showcaseVoiceFilter,
        showcaseSentenceFilter,
      ]
    );

    const { modelLabelMap, modelMetaMap } = useMemo(() => {
      const builtModels = buildVoiceArenaModels(trainingEngines, catalogModels, installedModels);
      const labels = new Map<string, string>();
      const metas = new Map<string, ShowcaseModelMeta>();
      for (const m of builtModels) {
        labels.set(m.key, m.label);
        metas.set(m.key, {
          diskGb: m.diskGb,
          vramGb: m.vramGb,
          supportsNativeVoice: m.supportsNativeVoice,
          supportsZeroShotClone: m.supportsZeroShotClone,
          supportsLora: Boolean(
            m.trainingEngineId || m.supportsRuntimeLora || m.supportsMergeLora
          ),
        });
      }
      return { modelLabelMap: labels, modelMetaMap: metas };
    }, [trainingEngines, catalogModels, installedModels]);

    const getShowcaseModelLabel = useCallback(
      (k: string) => modelLabelMap.get(k) ?? k,
      [modelLabelMap]
    );
    const getShowcaseModelMeta = useCallback(
      (k: string) => modelMetaMap.get(k),
      [modelMetaMap]
    );

    const showcaseNestedGroups = useMemo(() => {
      const nested = buildNestedShowcaseSections(filteredShowcaseSamples, showcaseGroupBy, {
        getModelLabel: getShowcaseModelLabel,
        fallbackNativeVoice: t('benchmarks.voiceArena.showcaseVoiceNativeFallback'),
        fallbackClonedVoice: t('benchmarks.voiceArena.showcaseVoiceClonedFallback'),
      });
      return sortNestedShowcaseGroups(nested, showcaseSortBy, showcaseSortDir, getShowcaseModelMeta);
    }, [
      filteredShowcaseSamples,
      showcaseGroupBy,
      showcaseSortBy,
      showcaseSortDir,
      getShowcaseModelLabel,
      getShowcaseModelMeta,
      t,
    ]);

    const showcaseTrackLabel = useCallback(
      (track: ShowcaseLoraTrack): string => {
        switch (track) {
          case 'native':
            return t('benchmarks.voiceArena.showcaseTrackNative');
          case 'clone':
            return t('benchmarks.voiceArena.showcaseTrackClone');
          case 'lora-smoke':
            return t('benchmarks.voiceArena.showcaseTrackLoraSmoke');
          case 'lora-pilot':
            return t('benchmarks.voiceArena.showcaseTrackLoraPilot');
          case 'lora-full':
            return t('benchmarks.voiceArena.showcaseTrackLoraFull');
        }
      },
      [t]
    );

    const showcaseStageLabel = useCallback(
      (stage: ShowcaseStage): string => {
        switch (stage) {
          case 'native':
            return t('benchmarks.voiceArena.showcaseStageNative');
          case 'zero-shot':
            return t('benchmarks.voiceArena.showcaseStageZeroShot');
          case 'smoke':
            return t('benchmarks.voiceArena.showcaseStageSmoke');
          case 'pilot':
            return t('benchmarks.voiceArena.showcaseStagePilot');
          case 'full':
            return t('benchmarks.voiceArena.showcaseStageFull');
        }
      },
      [t]
    );

    const handlePickShowcaseDir = useCallback(async () => {
      try {
        const picked = await open({ multiple: false, directory: true });
        if (typeof picked !== 'string' || !picked.trim()) return;
        const dir = picked.trim();
        setShowcaseLoading(true);
        setShowcaseError(null);
        const manifest = await api.voiceTrainingLoadShowcaseManifest(dir);
        setShowcaseManifest(manifest);
        onUpdateSettings?.({
          ...settings,
          plugin_configs: {
            ...(settings.plugin_configs ?? {}),
            visiglot_voice_showcase: { dir },
          },
        });
        onShowToast?.(
          t('benchmarks.voiceArena.showcaseLoadedToast', {
            count: manifest.samples.length,
            defaultValue: 'Loaded {{count}} preview samples.',
          }),
          'success'
        );
      } catch (err) {
        const msg = String(err).slice(0, 160);
        setShowcaseError(msg);
        onShowToast?.(msg, 'error');
        logger.warn('VoiceArena', 'Failed to load showcase folder', msg);
      } finally {
        setShowcaseLoading(false);
      }
    }, [settings, onUpdateSettings, onShowToast, t]);

    const handleClearShowcaseDir = useCallback(() => {
      setShowcaseManifest(null);
      setShowcaseError(null);
      setActiveShowcaseSample(null);
      if (onUpdateSettings) {
        const nextConfigs = { ...(settings.plugin_configs ?? {}) };
        delete nextConfigs.visiglot_voice_showcase;
        onUpdateSettings({ ...settings, plugin_configs: nextConfigs });
      }
    }, [settings, onUpdateSettings]);

    useEffect(() => {
      return () => {
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current = null;
        }
      };
    }, []);

    const allModels = useMemo(
      () => buildVoiceArenaModels(trainingEngines, catalogModels, installedModels),
      [trainingEngines, catalogModels, installedModels]
    );

    const polishAssessmentsByKey = useMemo(() => {
      const map = new Map<string, PolishReadinessAssessment>();
      for (const m of allModels) {
        const obs: PolishMetricObservation[] = [];
        const samples = showcaseByModelKey.get(m.key);
        if (samples) {
          for (const s of samples) {
            obs.push({
              language: s.language,
              mode: s.mode,
              werPct: s.werPct,
              spkSimPct: s.spkSimPct,
              durationSec: s.durationSec,
              text: s.text,
            });
          }
        }
        const live = results[m.key];
        if (live && live.status === 'ok') {
          obs.push({
            language,
            mode: live.mode,
            werPct: live.werPct,
            spkSimPct: live.speakerSimilarityPct,
            durationSec: live.durationSec,
            text: promptText,
          });
        }
        map.set(
          m.key,
          assessModelPolishReadiness(m.key, obs, { polishNative: m.polishNative })
        );
      }
      return map;
    }, [allModels, showcaseByModelKey, results, language, promptText]);

    const polishSummary = useMemo(
      () =>
        summarizePolishReadiness(
          allModels
            .filter((m) => m.runnableInArena)
            .map((m) => polishAssessmentsByKey.get(m.key))
            .filter((x): x is PolishReadinessAssessment => Boolean(x))
        ),
      [allModels, polishAssessmentsByKey]
    );

    const filteredModels = useMemo(
      () =>
        filterVoiceArenaModels(allModels, {
          category: scopeTab,
          search: searchQuery,
          commercialSafeOnly,
          polishOnly,
          runtimeLoraOnly,
          cloneOnly,
          installedOnly: false,
        }).filter((m) =>
          polishTierFilter ? polishAssessmentsByKey.get(m.key)?.tier === polishTierFilter : true
        ),
      [
        allModels,
        scopeTab,
        searchQuery,
        commercialSafeOnly,
        polishOnly,
        runtimeLoraOnly,
        cloneOnly,
        polishTierFilter,
        polishAssessmentsByKey,
      ]
    );

    const effectiveRefAudio = useMemo(() => {
      if (mode === 'profile') return selectedProfile?.reference_audio_path?.trim() ?? '';
      if (mode === 'upload' || mode === 'lora') return referenceAudioPath.trim();
      return '';
    }, [mode, selectedProfile, referenceAudioPath]);

    const effectiveRefText = useMemo(() => {
      if (mode === 'profile') return selectedProfile?.reference_text?.trim() ?? '';
      if (mode === 'upload' || mode === 'lora') return referenceText.trim();
      return '';
    }, [mode, selectedProfile, referenceText]);

    const effectiveLoraPath = useMemo(() => {
      if (mode === 'profile') return selectedProfile?.lora_path?.trim() ?? '';
      if (mode === 'lora') return loraPath.trim();
      return '';
    }, [mode, selectedProfile, loraPath]);

    const effectiveLoraScale = useMemo(() => {
      if (mode === 'profile' && typeof selectedProfile?.lora_scale === 'number') {
        return selectedProfile.lora_scale;
      }
      return loraScale;
    }, [mode, selectedProfile, loraScale]);

    const effectiveStylePrompt = useMemo(() => {
      if (mode === 'profile') return selectedProfile?.style_prompt?.trim() ?? '';
      return stylePrompt.trim();
    }, [mode, selectedProfile, stylePrompt]);

    // Split visible models into 3 calm, scannable groups.
    const groupedModels = useMemo(() => {
      const localReady: Array<{ model: VoiceArenaModelEntry; compat: ModeCompatibility }> = [];
      const notInstalled: Array<{ model: VoiceArenaModelEntry; compat: ModeCompatibility }> = [];
      const incompatible: Array<{ model: VoiceArenaModelEntry; compat: ModeCompatibility }> = [];

      for (const model of filteredModels) {
        const compat = evaluateModeCompatibility(model, mode, {
          hasRefAudio: Boolean(effectiveRefAudio),
          hasLoraPath: Boolean(effectiveLoraPath),
          language,
        });
        if (!model.runnableInArena || compat.status === 'unsupported') {
          incompatible.push({ model, compat });
        } else if (model.installed) {
          localReady.push({ model, compat });
        } else {
          notInstalled.push({ model, compat });
        }
      }
      const sortBucket = (
        arr: Array<{ model: VoiceArenaModelEntry; compat: ModeCompatibility }>
      ) => {
        if (runnerSortBy === 'default') return arr;
        const cmpNull = (a: number | null | undefined, b: number | null | undefined) => {
          const va = typeof a === 'number' && Number.isFinite(a) ? a : null;
          const vb = typeof b === 'number' && Number.isFinite(b) ? b : null;
          if (va === null && vb === null) return 0;
          if (va === null) return 1;
          if (vb === null) return -1;
          return runnerSortDir === 'asc' ? va - vb : vb - va;
        };
        return [...arr].sort((x, y) => {
          const mx = x.model;
          const my = y.model;
          let cmp = 0;
          switch (runnerSortBy) {
            case 'name':
              cmp =
                runnerSortDir === 'asc'
                  ? mx.label.localeCompare(my.label)
                  : my.label.localeCompare(mx.label);
              break;
            case 'model-size':
              cmp = cmpNull(mx.diskGb ?? mx.vramGb, my.diskGb ?? my.vramGb);
              break;
            case 'vram':
              cmp = cmpNull(mx.vramGb, my.vramGb);
              break;
            case 'wer': {
              const wx =
                results[mx.key]?.status === 'ok' && typeof results[mx.key]?.werPct === 'number'
                  ? results[mx.key]?.werPct
                  : polishAssessmentsByKey.get(mx.key)?.bestPlWerPct;
              const wy =
                results[my.key]?.status === 'ok' && typeof results[my.key]?.werPct === 'number'
                  ? results[my.key]?.werPct
                  : polishAssessmentsByKey.get(my.key)?.bestPlWerPct;
              cmp = cmpNull(wx, wy);
              break;
            }
            case 'spk': {
              const sx =
                results[mx.key]?.status === 'ok' &&
                typeof results[mx.key]?.speakerSimilarityPct === 'number'
                  ? results[mx.key]?.speakerSimilarityPct
                  : polishAssessmentsByKey.get(mx.key)?.bestPlSpkSimPct;
              const sy =
                results[my.key]?.status === 'ok' &&
                typeof results[my.key]?.speakerSimilarityPct === 'number'
                  ? results[my.key]?.speakerSimilarityPct
                  : polishAssessmentsByKey.get(my.key)?.bestPlSpkSimPct;
              cmp = cmpNull(sx, sy);
              break;
            }
            case 'rtf': {
              const rx = results[mx.key]?.status === 'ok' ? results[mx.key]?.rtf : null;
              const ry = results[my.key]?.status === 'ok' ? results[my.key]?.rtf : null;
              cmp = cmpNull(rx, ry);
              break;
            }
          }
          return cmp !== 0 ? cmp : mx.label.localeCompare(my.label);
        });
      };

      return {
        localReady: sortBucket(localReady),
        notInstalled: sortBucket(notInstalled),
        incompatible: sortBucket(incompatible),
      };
    }, [
      filteredModels,
      mode,
      effectiveRefAudio,
      effectiveLoraPath,
      language,
      runnerSortBy,
      runnerSortDir,
      results,
      polishAssessmentsByKey,
    ]);

    const isNotInstalledExpanded =
      expandNotInstalled ?? (groupedModels.localReady.length === 0 || Boolean(searchQuery.trim()));

    // Derive default selection (installed runnable TTS models, or first 3 runnable) until user customizes.
    const effectiveSelectedKeys = useMemo<Set<string>>(() => {
      if (selectedKeys !== null) return selectedKeys;
      const installed = allModels.filter((m) => m.runnableInArena && m.installed);
      return new Set(installed.slice(0, 6).map((m) => m.key));
    }, [selectedKeys, allModels]);

    const stopPlayback = useCallback(() => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      setPlayingId(null);
    }, []);

    const playAudioFile = useCallback(
      async (path: string, id: string) => {
        if (playingId === id) {
          stopPlayback();
          return;
        }
        stopPlayback();
        try {
          const dataUrl = await api.readDubbingAudioDataUrl(path);
          const audio = new Audio(dataUrl);
          audioRef.current = audio;
          setPlayingId(id);
          audio.onended = () => setPlayingId(null);
          audio.onerror = () => setPlayingId(null);
          await audio.play();
        } catch (err) {
          setPlayingId(null);
          logger.warn('VoiceArena', 'Audio playback failed', String(err));
          onShowToast?.(
            t('benchmarks.voiceArena.playbackError', {
              defaultValue: 'Could not play audio preview.',
            }),
            'error'
          );
        }
      },
      [playingId, stopPlayback, onShowToast, t]
    );

    const handlePlayShowcaseSample = useCallback(
      async (sample: VoiceShowcaseSample) => {
        const id = `showcase-${sample.id}`;
        setActiveShowcaseSample(sample);
        await playAudioFile(sample.audioPath, id);
      },
      [playAudioFile]
    );

    const handlePickReferenceAudio = useCallback(async () => {
      try {
        const picked = await open({
          multiple: false,
          filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }],
        });
        if (typeof picked === 'string' && picked.trim()) {
          setReferenceAudioPath(picked.trim());
        }
      } catch (err) {
        logger.debug('VoiceArena', 'Audio picker unavailable', String(err));
      }
    }, []);

    const handlePickLora = useCallback(async (directory: boolean) => {
      try {
        const picked = await open({
          multiple: false,
          directory,
          filters: directory
            ? undefined
            : [{ name: 'LoRA Safetensors', extensions: ['safetensors', 'json'] }],
        });
        if (typeof picked === 'string' && picked.trim()) {
          setLoraPath(picked.trim());
        }
      } catch (err) {
        logger.debug('VoiceArena', 'LoRA picker unavailable', String(err));
      }
    }, []);

    const toggleModelSelection = useCallback(
      (key: string) => {
        setSelectedKeys((prev) => {
          const next = new Set(prev ?? effectiveSelectedKeys);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      },
      [effectiveSelectedKeys]
    );

    const handleSelectVisibleReady = useCallback(() => {
      const next = new Set<string>();
      const source =
        groupedModels.localReady.length > 0 ? groupedModels.localReady : groupedModels.notInstalled;
      for (const item of source) {
        next.add(item.model.key);
      }
      setSelectedKeys(next);
    }, [groupedModels]);

    const parsedSeed = useMemo(() => {
      const trimmed = seedText.trim();
      if (!trimmed) return null;
      const n = Number(trimmed);
      return Number.isInteger(n) && n >= 0 ? n : null;
    }, [seedText]);

    const handleRunSelected = useCallback(async () => {
      const queue = allModels.filter((m) => effectiveSelectedKeys.has(m.key) && m.runnableInArena);
      if (queue.length === 0) {
        onShowToast?.(
          t('benchmarks.voiceArena.noModelsSelected', {
            defaultValue: 'Select at least one runnable TTS model first.',
          }),
          'info'
        );
        return;
      }
      const text = promptText.trim();
      if (!text) return;

      cancelRef.current = false;
      setRunning(true);
      setBlindRound(null);
      setBlindRevealed(false);
      setBlindWinner(null);
      stopPlayback();
      let pinnedA = pinAKey;
      let pinnedB = pinBKey;

      for (const row of queue) {
        if (cancelRef.current) break;
        const compat = evaluateModeCompatibility(row, mode, {
          hasRefAudio: Boolean(effectiveRefAudio),
          hasLoraPath: Boolean(effectiveLoraPath),
          language,
        });
        if (compat.status === 'unsupported') {
          setResults((prev) => ({
            ...prev,
            [row.key]: {
              status: 'unavailable',
              mode,
              message: t(`benchmarks.voiceArena.compat.${compat.reasonKey}`, {
                defaultValue: compat.reasonKey,
              }),
            },
          }));
          continue;
        }

        setActiveModelKey(row.key);
        const t0 = performance.now();
        const useLoraPath =
          effectiveLoraPath && row.supportsRuntimeLora ? effectiveLoraPath : null;
        const rowLoraScale =
          mode === 'lora'
            ? effectiveLoraScale
            : (row.recommendedLoraScale ?? effectiveLoraScale);

        try {
          const res = await api.generateAudiobookSegmentAudio({
            projectId: 'benchmark-voice-arena',
            chapterId: mode,
            segment: {
              id: `arena-${mode}-${row.key.replace(/[^a-z0-9]+/gi, '-')}`,
              index: 0,
              text,
              spokenTextOverride: text,
              voiceProfileId: mode === 'profile' ? selectedProfile?.id ?? null : null,
              voiceName:
                mode === 'native'
                  ? nativeVoiceName.trim() || 'default'
                  : selectedProfile?.voice_name || null,
              referenceAudioPath:
                effectiveRefAudio && row.supportsZeroShotClone ? effectiveRefAudio : null,
              referenceText:
                effectiveRefText && row.supportsZeroShotClone ? effectiveRefText : null,
              stylePrompt: effectiveStylePrompt || null,
              loraPath: useLoraPath,
              loraScale: useLoraPath ? rowLoraScale : null,
              pauseAfterMs: 0,
              audioQualityIssues: [],
              status: 'pending',
              takes: [],
            },
            language,
            voice:
              mode === 'native'
                ? nativeVoiceName.trim() || 'default'
                : selectedProfile?.voice_name || 'default',
            model: row.catalogModelId ?? row.key,
            backend: row.backend,
            cleanTextForSpeech: true,
            normalizePolishText: language.toLowerCase().startsWith('pl'),
            trimAudioSilence: true,
            forceRegenerate: true,
            speakerSettings: null,
            ttsOptions: {
              seed: parsedSeed ?? (mode === 'profile' ? selectedProfile?.seed ?? null : null),
              temperature:
                mode === 'profile' && typeof selectedProfile?.temperature === 'number'
                  ? selectedProfile.temperature
                  : null,
              referenceAudioPath:
                effectiveRefAudio && row.supportsZeroShotClone ? effectiveRefAudio : null,
              promptText:
                effectiveRefText && row.supportsZeroShotClone ? effectiveRefText : null,
              stylePrompt: effectiveStylePrompt || null,
            },
            pronunciationRules: [],
          });

          const wallMs = Math.round(performance.now() - t0);
          const dur =
            typeof res.audioDuration === 'number' && res.audioDuration > 0
              ? res.audioDuration
              : undefined;

          let asrSimilarity: number | null = null;
          let werPct: number | null = null;
          let asrError: string | null = null;
          if (verifyWithWhisper && res.audioFile && !cancelRef.current) {
            try {
              const verifyRes = await api.verifyAudioWithWhisper({
                audioPath: res.audioFile,
                expectedText: text,
                neighborTexts: [],
                asrBackend: 'whisper',
                modelPath: 'small',
                language,
                useGpu: true,
                gpuDevice: null,
                transcriptionMode: 'verbatim',
                whisperComputeType: 'auto',
                whisperVadFilter: true,
                whisperInitialPrompt: null,
                autoReleaseModels: true,
              });
              asrSimilarity = verifyRes.similarity;
              werPct = Math.round((1 - verifyRes.similarity) * 100);
            } catch (err) {
              asrError = String(err).slice(0, 120);
            }
          }

          let speakerSimilarityPct: number | null = null;
          let speakerError: string | null = null;
          if (
            measureSpeakerSimilarity &&
            effectiveRefAudio &&
            res.audioFile &&
            !cancelRef.current
          ) {
            try {
              const sim = await api.computeSpeakerSimilarityAudiocpp(
                effectiveRefAudio,
                res.audioFile,
                speakerModelId
              );
              speakerSimilarityPct = Number(sim.similarityPct.toFixed(1));
            } catch (err) {
              speakerError = String(err).slice(0, 120);
            }
          }

          setResults((prev) => ({
            ...prev,
            [row.key]: {
              status: 'ok' as const,
              mode,
              wallMs,
              durationSec: dur,
              rtf: dur ? Number((wallMs / 1000 / dur).toFixed(2)) : undefined,
              snrDb: res.audioSnrDb ?? null,
              lufs: res.audioLufs ?? null,
              acousticScore: res.audioAcousticScore ?? null,
              asrSimilarity,
              werPct,
              asrError,
              speakerSimilarityPct,
              speakerError,
              audioFile: res.audioFile ?? null,
            },
          }));
          if (!pinnedA) {
            pinnedA = row.key;
            setPinAKey(row.key);
          } else if (!pinnedB && row.key !== pinnedA) {
            pinnedB = row.key;
            setPinBKey(row.key);
          }
        } catch (err) {
          const msg = String(err);
          const notInstalled = /not found|missing|not installed|download/i.test(msg);
          logger.warn('VoiceArena', `Synthesis failed for ${row.key}`, msg);
          setResults((prev) => ({
            ...prev,
            [row.key]: {
              status: notInstalled ? 'unavailable' : 'error',
              mode,
              message: msg.slice(0, 160),
            },
          }));
        }
      }

      setActiveModelKey(null);
      setRunning(false);
    }, [
      allModels,
      effectiveSelectedKeys,
      promptText,
      mode,
      effectiveRefAudio,
      effectiveRefText,
      effectiveLoraPath,
      effectiveLoraScale,
      effectiveStylePrompt,
      language,
      nativeVoiceName,
      selectedProfile,
      parsedSeed,
      verifyWithWhisper,
      measureSpeakerSimilarity,
      speakerModelId,
      pinAKey,
      pinBKey,
      stopPlayback,
      onShowToast,
      t,
    ]);

    const handleStop = useCallback(() => {
      cancelRef.current = true;
    }, []);

    const playableKeys = useMemo(
      () =>
        Object.entries(results)
          .filter(([, r]) => r.status === 'ok' && Boolean(r.audioFile))
          .map(([k]) => k),
      [results]
    );

    const handleStartBlindRound = useCallback(() => {
      stopPlayback();
      const pool = playableKeys.map((key) => ({
        key,
        audioFile: results[key].audioFile as string,
      }));
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      setBlindRound(
        pool.map((item, idx) => ({
          label: `${t('benchmarks.voiceArena.sampleWord', { defaultValue: 'Sample' })} ${letters[idx] ?? idx + 1}`,
          key: item.key,
          audioFile: item.audioFile,
        }))
      );
      setBlindRevealed(false);
      setBlindWinner(null);
    }, [playableKeys, results, stopPlayback, t]);

    const handleVoteBlind = useCallback(
      (cand: BlindCandidate) => {
        if (!blindRound || blindRevealed) return;
        setBlindWinner(cand.key);
        setBlindRevealed(true);
        setBlindVotes((prev) => [
          {
            timestamp: new Date().toISOString(),
            mode,
            winnerKey: cand.key,
            candidates: blindRound.map((c) => c.key),
          },
          ...prev,
        ]);
      },
      [blindRound, blindRevealed, mode]
    );

    const handleExportJson = useCallback(() => {
      const json = buildVoiceArenaExportJson({
        mode,
        language,
        promptText,
        referenceAudioPath: effectiveRefAudio,
        loraPath: effectiveLoraPath,
        loraScale: effectiveLoraScale,
        seed: parsedSeed,
        verifyWithWhisper,
        measureSpeakerSimilarity,
        models: allModels,
        results,
        blindVotes,
      });
      downloadTextFile(
        json,
        `visiglot-voice-lora-benchmark-${new Date().toISOString().slice(0, 10)}.json`,
        'application/json'
      );
    }, [
      mode,
      language,
      promptText,
      effectiveRefAudio,
      effectiveLoraPath,
      effectiveLoraScale,
      parsedSeed,
      verifyWithWhisper,
      measureSpeakerSimilarity,
      allModels,
      results,
      blindVotes,
    ]);

    const pinA = pinAKey ? allModels.find((m) => m.key === pinAKey) : null;
    const pinB = pinBKey ? allModels.find((m) => m.key === pinBKey) : null;
    const resA = pinAKey ? results[pinAKey] : undefined;
    const resB = pinBKey ? results[pinBKey] : undefined;

    const selectedRunnableCount = useMemo(
      () => allModels.filter((m) => effectiveSelectedKeys.has(m.key) && m.runnableInArena).length,
      [allModels, effectiveSelectedKeys]
    );

    const stats = useMemo(() => {
      const tts = allModels.filter((m) => m.category === 'tts');
      return {
        total: allModels.length,
        tts: tts.length,
        runtimeLora: allModels.filter((m) => m.supportsRuntimeLora).length,
        installed: allModels.filter((m) => m.installed).length,
      };
    }, [allModels]);

    const activeExtraFilterCount =
      Number(commercialSafeOnly) +
      Number(polishOnly) +
      Number(runtimeLoraOnly) +
      Number(cloneOnly);

    const measureSummaryText = useMemo(() => {
      const parts = [language.toUpperCase()];
      if (parsedSeed !== null) parts.push(`Seed ${parsedSeed}`);
      if (verifyWithWhisper) parts.push('WER');
      if (measureSpeakerSimilarity) parts.push('SIM');
      return parts.join(' · ');
    }, [language, parsedSeed, verifyWithWhisper, measureSpeakerSimilarity]);

    const modeOptions: Array<{
      id: VoiceArenaMode;
      icon: React.ReactNode;
      label: string;
      desc: string;
    }> = [
      {
        id: 'native',
        icon: <Volume2 size={13} />,
        label: t('benchmarks.voiceArena.modeNative', { defaultValue: 'Native' }),
        desc: t('benchmarks.voiceArena.modeNativeDesc', {
          defaultValue: 'Built-in default speaker per model',
        }),
      },
      {
        id: 'profile',
        icon: <UserCheck size={13} />,
        label: t('benchmarks.voiceArena.modeProfile', { defaultValue: 'Profile' }),
        desc: t('benchmarks.voiceArena.modeProfileDesc', {
          defaultValue: 'Saved voice profile (ref + LoRA)',
        }),
      },
      {
        id: 'upload',
        icon: <Upload size={13} />,
        label: t('benchmarks.voiceArena.modeUpload', { defaultValue: 'WAV' }),
        desc: t('benchmarks.voiceArena.modeUploadDesc', {
          defaultValue: 'Zero-shot clone from your reference file',
        }),
      },
      {
        id: 'lora',
        icon: <Sparkles size={13} />,
        label: t('benchmarks.voiceArena.modeLora', { defaultValue: 'LoRA' }),
        desc: t('benchmarks.voiceArena.modeLoraDesc', {
          defaultValue: 'Compare trained adapters with scale',
        }),
      },
    ];

    const activeModeMeta = modeOptions.find((o) => o.id === mode) ?? modeOptions[0];

    const renderModelRow = (
      item: { model: VoiceArenaModelEntry; compat: ModeCompatibility },
      muted = false
    ) => {
      const { model: row, compat } = item;
      const r = results[row.key];
      const isRunningRow = running && activeModelKey === row.key;
      const checked = effectiveSelectedKeys.has(row.key);
      const plAssessForRow = polishAssessmentsByKey.get(row.key);
      const showPlInlineDot = row.polishNative && plAssessForRow?.tier !== 'strong';
      const roleHint =
        row.key === 'zonos3-mini-raw-ref'
          ? t('benchmarks.voiceArena.roleHintRawRef', { defaultValue: 'Optional raw-audio encoder (+3 GB VRAM)' })
          : row.key === 'qwen3-tts-0.6b-base'
            ? t('benchmarks.voiceArena.roleHintQwen06b', { defaultValue: 'Compact base model for cloning' })
            : row.key === 'qwen3-tts-1.7b-base'
              ? t('benchmarks.voiceArena.roleHintQwen17b', { defaultValue: 'High-quality base model for cloning' })
              : row.key === 'qwen3-tts-1.7b-voicedesign'
                ? t('benchmarks.voiceArena.roleHintQwenDesign', { defaultValue: 'Prompt-designed voices (no ref cloning)' })
                : null;
      const capabilityTokens: Array<{ text: string; ltr?: boolean }> = [
        showPlInlineDot ? { text: 'PL', ltr: true } : null,
        row.supportsZeroShotClone
          ? { text: t('benchmarks.voiceArena.capClone', { defaultValue: 'Clone' }) }
          : null,
        row.supportsRuntimeLora
          ? { text: t('benchmarks.voiceArena.capRuntimeLoraShort', { defaultValue: 'LoRA' }), ltr: true }
          : row.supportsMergeLora
            ? { text: t('benchmarks.voiceArena.capMergeLora', { defaultValue: 'Merge LoRA' }) }
            : null,
        row.category !== 'tts' ? { text: row.category.toUpperCase(), ltr: true } : null,
        row.vramGb !== null ? { text: `${row.vramGb.toFixed(0)} GB VRAM`, ltr: true } : null,
        !row.installed && row.diskGb !== null ? { text: `${row.diskGb.toFixed(1)} GB`, ltr: true } : null,
        row.sampleRate !== null ? { text: `${(row.sampleRate / 1000).toFixed(1)} kHz`, ltr: true } : null,
      ].filter((x): x is { text: string; ltr?: boolean } => x !== null);

      return (
        <div
          key={row.key}
          data-testid={`voice-arena-row-${row.key}`}
          className={`rounded-lg border px-3 py-2 transition-colors ${
            checked && row.runnableInArena
              ? 'border-[var(--accent)]/55 bg-[var(--accent)]/6'
              : 'border-[var(--border)] bg-[var(--bg)]/45 hover:bg-[var(--panel-hover)]/50'
          } ${muted ? 'opacity-80' : ''}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              className={`flex items-start gap-2.5 min-w-0 flex-1 ${
                row.runnableInArena && row.installed && !running ? 'cursor-pointer' : 'cursor-default'
              }`}
            >
              {row.runnableInArena && row.installed && (
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={running}
                  onChange={() => toggleModelSelection(row.key)}
                  className="accent-[var(--accent)] mt-0.5 shrink-0 disabled:opacity-40"
                  aria-label={row.label}
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-[12.5px] font-semibold text-[var(--fg-heading)]">
                    {row.label}
                  </span>
                  {row.installed && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--c-new)]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--c-new)]" aria-hidden="true" />
                      {t('benchmarks.voiceArena.badgeInstalled', { defaultValue: 'Local' })}
                    </span>
                  )}
                  {(() => {
                    const plAssess = polishAssessmentsByKey.get(row.key);
                    if (!plAssess || plAssess.tier === 'untested') return null;
                    if (plAssess.tier === 'strong') {
                      return (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full border border-[var(--c-new)]/40 bg-[var(--c-new)]/10 text-[var(--c-new)]">
                          {t('benchmarks.voiceArena.plTierStrong')}
                        </span>
                      );
                    }
                    if (plAssess.tier === 'needs-training') {
                      return (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full border border-[var(--c-awaiting_permission)]/45 bg-[var(--c-awaiting_permission)]/10 text-[var(--c-awaiting_permission)]">
                          {t('benchmarks.voiceArena.plTierNeedsTraining')}
                        </span>
                      );
                    }
                    if (plAssess.tier === 'eos-collapse') {
                      return (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full border border-[var(--c-errored)]/50 bg-[var(--c-errored)]/12 text-[var(--c-errored)]">
                          {t('benchmarks.voiceArena.plTierEosCollapse')}
                        </span>
                      );
                    }
                    return (
                      <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full border border-[var(--c-errored)]/40 bg-[var(--c-errored)]/10 text-[var(--c-errored)]">
                        {t('benchmarks.voiceArena.plTierWeakBase')}
                      </span>
                    );
                  })()}
                </div>
                <div className="text-[10.5px] text-[var(--fg-dim)] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                  <span>
                    {capabilityTokens.map((tok, idx) => (
                      <React.Fragment key={`${tok.text}-${idx}`}>
                        {idx > 0 && <span aria-hidden="true"> · </span>}
                        {tok.ltr ? <bdi dir="ltr">{tok.text}</bdi> : tok.text}
                      </React.Fragment>
                    ))}
                  </span>
                  <span aria-hidden="true" className="opacity-35">·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${licenseBadgeTone(row.licenseTier)}`}
                    title={row.license}
                  >
                    {row.licenseTier === 'commercial-safe' ? (
                      <ShieldCheck size={10} />
                    ) : (
                      <ShieldAlert size={10} />
                    )}
                    <span>{shortLicense(row.license)}</span>
                  </span>
                </div>
                {roleHint && (
                  <div className="text-[10px] text-[var(--fg-dim)]/85 mt-0.5">
                    {roleHint}
                  </div>
                )}
              </div>
            </label>

            <div className="flex items-center gap-2 shrink-0">
              {isRunningRow ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--c-working)]">
                  <Loader2 size={11} className="animate-spin" />
                  <span>
                    {t('benchmarks.voiceArena.runningLabel', { defaultValue: 'Generating...' })}
                  </span>
                </span>
              ) : !row.runnableInArena ? (
                <span
                  title={t('benchmarks.voiceArena.unavailableReasonTip', {
                    defaultValue: 'Requires training or separate runtime; unavailable for live synthesis in this mode.',
                  })}
                  className="text-[10.5px] font-medium text-[var(--fg-dim)] italic whitespace-nowrap"
                >
                  {t(`benchmarks.voiceArena.compat.${compat.reasonKey}`, {
                    defaultValue: t('benchmarks.voiceArena.trainingOnlyBadge', { defaultValue: 'Unavailable' }),
                  })}
                </span>
              ) : !row.installed ? (
                onOpenModelCenter ? (
                  <button
                    type="button"
                    data-testid={`voice-arena-download-${row.key}`}
                    onClick={onOpenModelCenter}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-strong)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10.5px] font-semibold text-[var(--fg-heading)] cursor-pointer transition-colors"
                  >
                    <Download size={10} />
                    <span>
                      {t('benchmarks.voiceArena.downloadModelBtn', { defaultValue: 'Download' })}
                    </span>
                  </button>
                ) : (
                  <span className="text-[10.5px] text-[var(--fg-dim)]">
                    {t('modelCenter.statusNotDownloaded', { defaultValue: 'Not installed' })}
                  </span>
                )
              ) : compat.status === 'ready' ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--c-new)]">
                  <CheckCircle2 size={11} />
                  <span>{t('benchmarks.voiceArena.compat.ok', { defaultValue: 'Ready' })}</span>
                </span>
              ) : compat.status === 'warn' ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--c-awaiting_permission)]">
                  <AlertTriangle size={11} />
                  <span>
                    {t(`benchmarks.voiceArena.compat.${compat.reasonKey}`, {
                      defaultValue: compat.reasonKey,
                    })}
                  </span>
                </span>
              ) : (
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  {t(`benchmarks.voiceArena.compat.${compat.reasonKey}`, {
                    defaultValue: compat.reasonKey,
                  })}
                </span>
              )}
            </div>
          </div>

          {/* Instant pre-generated showcase speaker pills when loaded for this model */}
          {(() => {
            const rowSamples = showcaseByModelKey.get(row.key);
            const plAssess = polishAssessmentsByKey.get(row.key);
            const plProfile = plAssess?.profile ?? null;
            const showAdvice =
              plProfile &&
              (plAssess?.tier === 'needs-training' ||
                plAssess?.tier === 'weak-base' ||
                plAssess?.tier === 'eos-collapse' ||
                Boolean(rowSamples?.length));
            if ((!rowSamples || rowSamples.length === 0) && !showAdvice) return null;
            return (
              <div className="mt-2 pt-1.5 border-t border-[var(--border)]/45 space-y-1">
                {rowSamples && rowSamples.length > 0 && (() => {
                  const rowTrackBuckets: Array<{
                    key: string;
                    label: string;
                    items: VoiceShowcaseSample[];
                  }> = [
                    {
                      key: 'native',
                      label: t('benchmarks.voiceArena.showcaseTrackNativeShort'),
                      items: rowSamples.filter((s) => resolveShowcaseTrack(s) === 'native'),
                    },
                    {
                      key: 'clone',
                      label: t('benchmarks.voiceArena.showcaseTrackCloneShort'),
                      items: rowSamples.filter((s) => resolveShowcaseTrack(s) === 'clone'),
                    },
                    {
                      key: 'lora',
                      label: t('benchmarks.voiceArena.showcaseTrackLoraShort'),
                      items: rowSamples.filter((s) =>
                        resolveShowcaseTrack(s).startsWith('lora-')
                      ),
                    },
                  ].filter((b) => b.items.length > 0);
                  const rowLangs = getAvailableShowcaseLanguages(rowSamples);
                  const showLangPrefix = rowLangs.length > 1;
                  return (
                    <div className="space-y-1">
                      {rowTrackBuckets.map((bucket) => (
                        <div key={bucket.key} className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--fg-dim)] min-w-[46px] shrink-0">
                            {bucket.label}
                          </span>
                          {bucket.items.map((sample) => {
                            const id = `showcase-${sample.id}`;
                            const isPlayingThis = playingId === id;
                            const stage = resolveShowcaseStage(sample);
                            const langCode = resolveShowcaseLanguage(sample);
                            const durShort =
                              typeof sample.durationSec === 'number'
                                ? `${sample.durationSec.toFixed(1)}s`
                                : null;
                            const werShort =
                              typeof sample.werPct === 'number'
                                ? `WER ${sample.werPct.toFixed(0)}%`
                                : null;
                            const tooltipParts = [
                              resolveShowcaseVoiceLabel(
                                sample,
                                t('benchmarks.voiceArena.showcaseVoiceNativeFallback'),
                                t('benchmarks.voiceArena.showcaseVoiceClonedFallback')
                              ),
                              langCode,
                              sample.text || sample.label,
                              formatDatasetSummary(sample),
                              typeof sample.trainSteps === 'number'
                                ? t('benchmarks.voiceArena.showcaseStepsShort', {
                                    steps: sample.trainSteps,
                                  })
                                : null,
                              sample.note,
                            ].filter(Boolean);
                            return (
                              <button
                                key={sample.id}
                                type="button"
                                data-testid={`voice-arena-showcase-play-${sample.id}`}
                                onClick={() => void handlePlayShowcaseSample(sample)}
                                title={tooltipParts.join(' · ')}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer transition-colors ${
                                  isPlayingThis
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                    : `${showcaseStageBadgeClass(stage)} hover:border-[var(--accent)]/60`
                                }`}
                              >
                                {isPlayingThis ? <Square size={9} /> : <Volume2 size={10} />}
                                {showLangPrefix && langCode !== 'OTHER' && (
                                  <span className="font-mono text-[9px] opacity-80">{langCode}</span>
                                )}
                                <span>{sample.label}</span>
                                {durShort && (
                                  <span className="opacity-75 font-mono text-[9.5px]">
                                    {durShort}
                                  </span>
                                )}
                                {werShort && (
                                  <span className="opacity-85 font-mono text-[9.5px]">
                                    {werShort}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  );
                })()}
                {showAdvice && plProfile && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--fg-dim)]">
                    {plProfile.measuredGain && (
                      <span className="font-mono text-[var(--fg)]">
                        {t('benchmarks.voiceArena.plMeasuredDelta', {
                          from: plProfile.measuredGain.fromWerPct.toFixed(1),
                          to: plProfile.measuredGain.toWerPct.toFixed(1),
                          steps: plProfile.measuredGain.steps,
                          sim: plProfile.measuredGain.bestSpkSimPct.toFixed(1),
                        })}
                      </span>
                    )}
                    <span className="text-[var(--c-new)]">
                      {t(
                        plProfile.scalingHelps === 'high'
                          ? 'benchmarks.voiceArena.plScalingHelpsHigh'
                          : plProfile.scalingHelps === 'moderate'
                            ? 'benchmarks.voiceArena.plScalingHelpsModerate'
                            : plProfile.scalingHelps === 'limited'
                              ? 'benchmarks.voiceArena.plScalingHelpsLimited'
                              : 'benchmarks.voiceArena.plScalingHelpsNone'
                      )}
                    </span>
                    <span aria-hidden="true" className="opacity-35">·</span>
                    <span className="font-mono">
                      {t('benchmarks.voiceArena.plRecLine', {
                        lr: plProfile.recommended.learningRate,
                        epochs: plProfile.recommended.epochs,
                        rank: plProfile.recommended.loraRank,
                        scale: plProfile.recommended.loraScale,
                        hours: plProfile.recommended.recommendedHours,
                      })}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Results appear strictly after running — zero empty placeholder voids */}
          {r && (
            <div className="mt-2 pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
              {r.status === 'ok' ? (
                <>
                  <span className="font-mono tabular-nums text-[var(--c-new)]">
                    {r.wallMs}ms{r.rtf !== undefined ? ` · RTF ${r.rtf}` : ''}
                    {typeof r.snrDb === 'number' ? ` · ${Math.round(r.snrDb)} dB` : ''}
                    {typeof r.acousticScore === 'number'
                      ? ` · DSP ${r.acousticScore.toFixed(1)}`
                      : ''}
                    {typeof r.werPct === 'number' ? ` · WER ${r.werPct}%` : ''}
                    {typeof r.speakerSimilarityPct === 'number'
                      ? ` · SIM ${r.speakerSimilarityPct}%`
                      : ''}
                  </span>
                  {r.audioFile && (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void playAudioFile(r.audioFile as string, `row-${row.key}`)}
                        className="btn-secondary !py-0.5 !px-2 text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {playingId === `row-${row.key}` ? <Square size={10} /> : <Play size={10} />}
                        <span>
                          {playingId === `row-${row.key}`
                            ? t('benchmarks.voiceArena.stopBtn', { defaultValue: 'Stop' })
                            : t('benchmarks.voiceArena.playBtn', { defaultValue: 'Play' })}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPinAKey(row.key)}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                          pinAKey === row.key
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)]'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => setPinBKey(row.key)}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                          pinBKey === row.key
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)]'
                        }`}
                      >
                        B
                      </button>
                    </div>
                  )}
                </>
              ) : r.status === 'unavailable' ? (
                <span className="text-[var(--fg-dim)]" title={r.message}>
                  {r.message ||
                    t('benchmarks.voiceArena.notAvailable', { defaultValue: 'Unavailable' })}
                </span>
              ) : (
                <span className="text-[var(--c-errored)]" title={r.message}>
                  {t('benchmarks.voiceArena.errorLabel', { defaultValue: 'Error' })}
                  {r.message ? `: ${r.message}` : ''}
                </span>
              )}
            </div>
          )}
        </div>
      );
    };

    const hasResults = Object.keys(results).length > 0;

    return (
      <div data-testid="voice-cloning-arena-tab" className="space-y-3">
        {/* Compact single-line header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Mic size={16} className="text-[var(--accent)] shrink-0" />
            <h2 className="text-[14px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.voiceArena.title', {
                defaultValue: 'Voices, Cloning & LoRA Arena',
              })}
            </h2>
            <HelpTip
              text={t('benchmarks.voiceArena.tooltip', {
                defaultValue:
                  'Runs real local synthesis across selected models on the exact same voice source and line. No synthetic scores — only measured latency, RTF, DSP, Whisper WER, and speaker similarity.',
              })}
            />
            <span className="text-[11px] text-[var(--fg-dim)] tabular-nums">
              {t('benchmarks.voiceArena.compactSummary', {
                tts: stats.tts,
                installed: stats.installed,
                lora: stats.runtimeLora,
                defaultValue: '{{tts}} TTS · {{installed}} local · {{lora}} runtime LoRA',
              })}
            </span>
          </div>
          <button
            type="button"
            data-testid="voice-arena-refresh-env-btn"
            onClick={() => void refreshEnvironment()}
            disabled={envRefreshing}
            className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={envRefreshing ? 'animate-spin' : ''} />
            <span>
              {t('benchmarks.voiceArena.refreshEnvBtn', { defaultValue: 'Scan installed' })}
            </span>
          </button>
        </div>

        {/* Top-level view switcher: full-page Ready-made Samples vs Live Generator/Runner */}
        <div
          role="tablist"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[var(--border)] bg-[var(--panel)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={arenaView === 'showcase'}
            data-testid="voice-arena-view-showcase"
            onClick={() => setArenaView('showcase')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold cursor-pointer transition-colors border ${
              arenaView === 'showcase'
                ? 'bg-[var(--control-bg)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Volume2 size={13} className={arenaView === 'showcase' ? 'text-[var(--accent)]' : ''} />
            <span>{t('benchmarks.voiceArena.arenaViewShowcase')}</span>
            {showcaseManifest && (
              <span className="px-1.5 py-0 rounded-full font-mono text-[10px] tabular-nums bg-[var(--panel)] text-[var(--fg-dim)]">
                {showcaseManifest.samples.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={arenaView === 'runner'}
            data-testid="voice-arena-view-runner"
            onClick={() => setArenaView('runner')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold cursor-pointer transition-colors border ${
              arenaView === 'runner'
                ? 'bg-[var(--control-bg)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Mic size={13} className={arenaView === 'runner' ? 'text-[var(--accent)]' : ''} />
            <span>{t('benchmarks.voiceArena.arenaViewRunner')}</span>
            <span className="px-1.5 py-0 rounded-full font-mono text-[10px] tabular-nums bg-[var(--panel)] text-[var(--fg-dim)]">
              {stats.installed}/{stats.tts}
            </span>
          </button>
        </div>

        {/* Instant Pre-Generated Showcase — dedicated full-page tab (no cramped inner scrollbox) */}
        {arenaView === 'showcase' ? (
        <section
          data-testid="voice-arena-showcase-strip"
          className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Volume2 size={14} className="text-[var(--accent)] shrink-0" />
              <span className="text-[12.5px] font-semibold text-[var(--fg-heading)]">
                {t('benchmarks.voiceArena.showcaseTitle', {
                  defaultValue: 'Ready-made voice previews (instant listen)',
                })}
              </span>
              {showcaseManifest && (
                <span className="text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                  {hasActiveShowcaseFilter
                    ? t('benchmarks.voiceArena.showcaseCountFiltered', {
                        shown: filteredShowcaseSamples.length,
                        total: showcaseManifest.samples.length,
                      })
                    : t('benchmarks.voiceArena.showcaseCount', {
                        count: showcaseManifest.samples.length,
                        defaultValue: '{{count}} clips ready',
                      })}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {showcaseManifest && showcaseManifest.samples.length > 0 && (
                <div
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]"
                  role="group"
                  aria-label={t('benchmarks.voiceArena.showcaseLayoutLabel')}
                >
                  {(['table', 'matrix', 'cards'] as const).map((lv) => {
                    const active = showcaseLayout === lv;
                    const lk =
                      lv === 'table'
                        ? 'benchmarks.voiceArena.showcaseLayoutTable'
                        : lv === 'matrix'
                          ? 'benchmarks.voiceArena.showcaseLayoutMatrix'
                          : 'benchmarks.voiceArena.showcaseLayoutCards';
                    return (
                      <button
                        key={lv}
                        type="button"
                        data-testid={`voice-arena-showcase-layout-${lv}`}
                        onClick={() => setShowcaseLayout(lv)}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {t(lk)}
                      </button>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                data-testid="voice-arena-showcase-pick-btn"
                onClick={() => void handlePickShowcaseDir()}
                disabled={showcaseLoading}
                className="btn-secondary !py-1 !px-2.5 text-[10.5px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {showcaseLoading ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <FolderOpen size={11} />
                )}
                <span>
                  {showcaseManifest
                    ? t('benchmarks.voiceArena.showcaseChangeBtn', { defaultValue: 'Change folder' })
                    : t('benchmarks.voiceArena.showcaseLoadBtn', {
                        defaultValue: 'Load samples folder',
                      })}
                </span>
              </button>
              {showcaseManifest && (
                <button
                  type="button"
                  onClick={handleClearShowcaseDir}
                  className="btn-secondary !py-1 !px-2 text-[10.5px] cursor-pointer"
                >
                  {t('benchmarks.voiceArena.clearSelectionBtn', { defaultValue: 'Clear' })}
                </button>
              )}
            </div>
          </div>

          {showcaseError && (
            <p className="text-[10.5px] text-[var(--c-errored)]">{showcaseError}</p>
          )}

          {!showcaseManifest && !showcaseError && (
            <p className="text-[11px] text-[var(--fg-dim)]">
              {t('benchmarks.voiceArena.showcaseHint', {
                defaultValue:
                  'Select a folder with manifest.json and pre-rendered WAV/MP3 clips to compare native voices, cloning, and trained LoRAs instantly without loading any model.',
              })}
            </p>
          )}

          {showcaseManifest && showcaseManifest.samples.length > 0 && (
            <div className="space-y-3">
              {/* Compact 2-row Toolbar: (1) Sort pills + Group + Reset, (2) Tight faceted filters */}
              <div className="space-y-2 pt-0.5">
                {/* Row 1: 1-click Sort Pills + contextual Group By (hidden in Matrix) + Reset */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10.5px] text-[var(--fg-dim)] me-0.5">
                      {t('benchmarks.voiceArena.sortLabel')}
                    </span>
                    {(
                      [
                        { key: 'default', label: t('benchmarks.voiceArena.sortDefaultShort') },
                        { key: 'wer', label: 'WER' },
                        { key: 'cer', label: 'CER' },
                        { key: 'spk', label: 'SIM' },
                        { key: 'model-size', label: t('benchmarks.voiceArena.sortSizeShort') },
                        { key: 'date', label: t('benchmarks.voiceArena.sortDateShort') },
                      ] as Array<{ key: ShowcaseSortKey; label: string }>
                    ).map((opt) => {
                      const active = showcaseSortBy === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          data-testid={`voice-arena-showcase-sort-${opt.key}`}
                          onClick={() => handleToggleShowcaseSort(opt.key)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent)]/16 text-[var(--accent)]'
                              : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {active &&
                            opt.key !== 'default' &&
                            (showcaseSortDir === 'asc' ? (
                              <ArrowUp size={10} />
                            ) : (
                              <ArrowDown size={10} />
                            ))}
                        </button>
                      );
                    })}

                    {/* Compact overflow popover for secondary sort keys */}
                    {(() => {
                      const extraOptions: Array<{ key: ShowcaseSortKey; label: string }> = [
                        { key: 'vram', label: t('benchmarks.voiceArena.sortVram') },
                        { key: 'dataset', label: t('benchmarks.voiceArena.sortDataset') },
                        { key: 'steps', label: t('benchmarks.voiceArena.sortSteps') },
                        { key: 'duration', label: t('benchmarks.voiceArena.sortDuration') },
                        { key: 'name', label: t('benchmarks.voiceArena.sortName') },
                        ...(showcaseLayout === 'matrix'
                          ? [{ key: 'delta' as ShowcaseSortKey, label: t('benchmarks.voiceArena.sortDelta') }]
                          : []),
                      ];
                      const activeExtra = extraOptions.find((o) => o.key === showcaseSortBy);
                      return (
                        <div className="relative" ref={sortMoreRef}>
                          <button
                            type="button"
                            data-testid="voice-arena-showcase-sort-more"
                            onClick={() => setSortMoreOpen((v) => !v)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                              activeExtra
                                ? 'border-[var(--accent)] bg-[var(--accent)]/16 text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                            }`}
                          >
                            <span>
                              {activeExtra
                                ? activeExtra.label
                                : t('benchmarks.voiceArena.sortMoreBtn')}
                            </span>
                            {activeExtra &&
                              (showcaseSortDir === 'asc' ? (
                                <ArrowUp size={10} />
                              ) : (
                                <ArrowDown size={10} />
                              ))}
                            <ChevronDown size={10} />
                          </button>
                          {sortMoreOpen && (
                            <div className="absolute start-0 top-full mt-1 z-30 min-w-[175px] rounded-lg border border-[var(--border-strong)] bg-[var(--panel)] shadow-xl p-1 space-y-0.5">
                              {extraOptions.map((opt) => {
                                const active = showcaseSortBy === opt.key;
                                return (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => {
                                      handleToggleShowcaseSort(opt.key);
                                      setSortMoreOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-[10.5px] cursor-pointer text-start transition-colors ${
                                      active
                                        ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-semibold'
                                        : 'text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                                    }`}
                                  >
                                    <span>{opt.label}</span>
                                    {active &&
                                      (showcaseSortDir === 'asc' ? (
                                        <ArrowUp size={10} />
                                      ) : (
                                        <ArrowDown size={10} />
                                      ))}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {showcaseLayout !== 'matrix' && (
                    <>
                      <span
                        className="hidden sm:inline-block h-4 w-px bg-[var(--border)]/70"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10.5px] text-[var(--fg-dim)] me-0.5">
                          {t('benchmarks.voiceArena.showcaseGroupByLabel')}
                        </span>
                        {(['model', 'voice', 'language', 'sentence'] as const).map((gb) => {
                          const active = showcaseGroupBy === gb;
                          const labelKey =
                            gb === 'model'
                              ? 'benchmarks.voiceArena.showcaseGroupModel'
                              : gb === 'voice'
                                ? 'benchmarks.voiceArena.showcaseGroupVoice'
                                : gb === 'language'
                                  ? 'benchmarks.voiceArena.showcaseGroupLanguage'
                                  : 'benchmarks.voiceArena.showcaseGroupSentence';
                          return (
                            <button
                              key={gb}
                              type="button"
                              data-testid={`voice-arena-showcase-group-${gb}`}
                              onClick={() => setShowcaseGroupBy(gb)}
                              className={`px-2 py-0.5 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                              }`}
                            >
                              {t(labelKey)}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {hasActiveShowcaseControl && (
                    <button
                      type="button"
                      data-testid="voice-arena-showcase-reset"
                      onClick={handleResetShowcaseControls}
                      className="ms-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[10px] font-medium text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)] cursor-pointer transition-colors"
                    >
                      <RotateCcw size={10} />
                      <span>{t('benchmarks.voiceArena.sortResetBtn')}</span>
                    </button>
                  )}
                </div>

                {/* Row 2: Unified tight left-aligned faceted filter groups (no empty middle gap, no 3rd row) */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1.5 border-t border-[var(--border)]/45">
                  {availableShowcaseVoices.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-[var(--fg-dim)] me-0.5">
                        {t('benchmarks.voiceArena.showcaseFilterVoiceLabel')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowcaseVoiceFilter(null)}
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer ${
                          showcaseVoiceFilter === null
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {t('benchmarks.voiceArena.showcaseStageAll')}
                      </button>
                      {availableShowcaseVoices.map((voice) => {
                        const active = showcaseVoiceFilter === voice.key;
                        return (
                          <button
                            key={voice.key}
                            type="button"
                            data-testid={`voice-arena-showcase-voice-${voice.key}`}
                            onClick={() => setShowcaseVoiceFilter(active ? null : voice.key)}
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer transition-colors ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] hover:border-[var(--accent)]/60'
                            }`}
                          >
                            {voice.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {availableShowcaseLanguages.length > 1 && (
                    <>
                      <span
                        className="hidden sm:inline-block h-4 w-px bg-[var(--border)]/65"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-[var(--fg-dim)] me-0.5">
                          {t('benchmarks.voiceArena.showcaseFilterLangLabel')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowcaseLanguageFilter(null)}
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer ${
                            showcaseLanguageFilter === null
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {t('benchmarks.voiceArena.showcaseStageAll')}
                        </button>
                        {availableShowcaseLanguages.map((lang) => {
                          const active = showcaseLanguageFilter === lang;
                          return (
                            <button
                              key={lang}
                              type="button"
                              data-testid={`voice-arena-showcase-lang-${lang}`}
                              onClick={() => setShowcaseLanguageFilter(active ? null : lang)}
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] hover:border-[var(--accent)]/60'
                              }`}
                            >
                              {lang}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {availableShowcaseStages.length > 1 && (
                    <>
                      <span
                        className="hidden sm:inline-block h-4 w-px bg-[var(--border)]/65"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-[var(--fg-dim)] me-0.5">
                          {t('benchmarks.voiceArena.showcaseFilterLoraLabel')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowcaseStageFilter(null)}
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer ${
                            showcaseStageFilter === null
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {t('benchmarks.voiceArena.showcaseStageAll')}
                        </button>
                        {availableShowcaseStages.map((stage) => {
                          const active = showcaseStageFilter === stage;
                          return (
                            <button
                              key={stage}
                              type="button"
                              data-testid={`voice-arena-showcase-stage-${stage}`}
                              onClick={() => setShowcaseStageFilter(active ? null : stage)}
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : showcaseStageBadgeClass(stage)
                              }`}
                            >
                              {showcaseStageLabel(stage)}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {availableShowcaseSentences.length > 1 && (
                    <>
                      <span
                        className="hidden sm:inline-block h-4 w-px bg-[var(--border)]/65"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-[var(--fg-dim)] me-0.5">
                          {t('benchmarks.voiceArena.showcaseGroupSentence')}:
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowcaseSentenceFilter(null)}
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer ${
                            showcaseSentenceFilter === null
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {t('benchmarks.voiceArena.showcaseStageAll')}
                        </button>
                        {availableShowcaseSentences.map((opt) => {
                          const active = showcaseSentenceFilter === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              data-testid={`voice-arena-showcase-sentence-${opt.key}`}
                              onClick={() =>
                                setShowcaseSentenceFilter(active ? null : opt.key)
                              }
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-medium cursor-pointer transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                  : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg)] hover:border-[var(--accent)]/60'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {showcaseNestedGroups.length === 0 ? (
                <p className="text-[11px] text-[var(--fg-dim)] py-2">
                  {t('benchmarks.voiceArena.showcaseNoFilteredMatches')}
                </p>
              ) : (
                <VoiceShowcaseViews
                  layout={showcaseLayout}
                  groups={showcaseNestedGroups}
                  filteredSamples={filteredShowcaseSamples}
                  showcaseGroupBy={showcaseGroupBy}
                  sortBy={showcaseSortBy}
                  sortDir={showcaseSortDir}
                  onSortChange={handleToggleShowcaseSort}
                  playingId={playingId}
                  getModelLabel={getShowcaseModelLabel}
                  getModelMeta={getShowcaseModelMeta}
                  onPlaySample={(sample) => void handlePlayShowcaseSample(sample)}
                  stageLabel={showcaseStageLabel}
                  trackLabel={showcaseTrackLabel}
                  stageBadgeClass={showcaseStageBadgeClass}
                  trackTextClass={showcaseTrackTextClass}
                  werToneClass={showcaseWerToneClass}
                  fallbackNativeVoice={t('benchmarks.voiceArena.showcaseVoiceNativeFallback')}
                  fallbackClonedVoice={t('benchmarks.voiceArena.showcaseVoiceClonedFallback')}
                />
              )}

              {activeShowcaseSample && (
                <div className="sticky bottom-2 z-20 rounded-lg border border-[var(--accent)]/45 bg-[var(--panel)]/95 backdrop-blur-sm px-3 py-2 space-y-1 text-[11px] shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-[var(--fg-heading)]">
                        {allModels.find((m) => m.key === activeShowcaseSample.modelKey)?.label ??
                          activeShowcaseSample.modelKey}{' '}
                        · {activeShowcaseSample.label}
                      </span>
                      <span className="text-[10px] text-[var(--fg-dim)]">
                        {resolveShowcaseVoiceLabel(
                          activeShowcaseSample,
                          t('benchmarks.voiceArena.showcaseVoiceNativeFallback'),
                          t('benchmarks.voiceArena.showcaseVoiceClonedFallback')
                        )}
                      </span>
                      {activeShowcaseSample.sentenceLabel && (
                        <span className="text-[10px] text-[var(--accent)]">
                          {activeShowcaseSample.sentenceLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums shrink-0">
                      {typeof activeShowcaseSample.durationSec === 'number' && (
                        <span className="text-[var(--fg)]">
                          {activeShowcaseSample.durationSec.toFixed(2)}s
                        </span>
                      )}
                      {typeof activeShowcaseSample.werPct === 'number' && (
                        <span className={showcaseWerToneClass(activeShowcaseSample.werPct)}>
                          WER {activeShowcaseSample.werPct.toFixed(1)}%
                        </span>
                      )}
                      {typeof activeShowcaseSample.cerPct === 'number' && (
                        <span className="text-[var(--fg-dim)]">
                          CER {activeShowcaseSample.cerPct.toFixed(1)}%
                        </span>
                      )}
                      {typeof activeShowcaseSample.spkSimPct === 'number' && (
                        <span className="text-[var(--c-new)]">
                          SIM {activeShowcaseSample.spkSimPct.toFixed(1)}%
                        </span>
                      )}
                      {playingId === `showcase-${activeShowcaseSample.id}` && (
                        <button
                          type="button"
                          onClick={stopPlayback}
                          className="btn-secondary !py-0.5 !px-1.5 text-[10px] cursor-pointer"
                        >
                          <Square size={9} />
                        </button>
                      )}
                    </div>
                  </div>
                  {activeShowcaseSample.text && (
                    <p className="text-[10.5px] text-[var(--fg-dim)]">
                      &ldquo;{activeShowcaseSample.text}&rdquo;
                    </p>
                  )}
                  {activeShowcaseSample.note && (
                    <p className="text-[10px] font-mono text-[var(--fg-dim)]">
                      {activeShowcaseSample.note}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
        ) : (
        <>
        {/* Main 2-column workspace: setup left, scannable models right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* LEFT COLUMN — Step 1: Voice source & test line */}
          <section
            className={`lg:col-span-5 lg:sticky lg:top-4 lg:self-start rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3.5 space-y-3 transition-opacity ${
              groupedModels.localReady.length === 0 ? 'opacity-60' : ''
            }`}
          >
            {groupedModels.localReady.length === 0 && (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--control-bg)]/50 px-2.5 py-1.5 text-[10.5px] text-[var(--fg)] flex items-center gap-1.5">
                <Download size={12} className="text-[var(--accent)] shrink-0" />
                <span>
                  {t('benchmarks.voiceArena.downloadHintShort', {
                    defaultValue: 'Download at least 1 model on the right to enable live comparisons.',
                  })}
                </span>
              </div>
            )}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[var(--fg-heading)]">
                  {t('benchmarks.voiceArena.stepSourceTitle', {
                    defaultValue: '1. Voice source',
                  })}
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)] truncate">
                  {activeModeMeta.desc}
                </span>
              </div>

              <div
                className="grid grid-cols-4 gap-1 p-1 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/60"
                role="radiogroup"
                aria-label={t('benchmarks.voiceArena.modeGroupAria', {
                  defaultValue: 'Voice source mode',
                })}
              >
                {modeOptions.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`voice-arena-mode-${opt.id}`}
                      onClick={() => setMode(opt.id)}
                      className={`px-1.5 py-1.5 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer border ${
                        active
                          ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)] shadow-xs'
                          : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      {opt.icon}
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Active mode controls */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/45 p-2.5 space-y-2.5">
                {mode === 'native' && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[var(--fg-dim)]">
                      {t('benchmarks.voiceArena.nativeVoiceLabel', {
                        defaultValue: 'Speaker / preset name',
                      })}
                    </label>
                    <input
                      type="text"
                      list="voice-arena-native-presets"
                      data-testid="voice-arena-native-voice-input"
                      value={nativeVoiceName}
                      onChange={(e) => setNativeVoiceName(e.target.value)}
                      placeholder="default"
                      className="w-full px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[12px] text-[var(--fg)]"
                    />
                    <datalist id="voice-arena-native-presets">
                      <option value="default" />
                    </datalist>
                    <p className="text-[10px] text-[var(--fg-dim)]">
                      {t('benchmarks.voiceArena.nativeVoiceHint', {
                        defaultValue: 'Default built-in speaker (leave "default" if unsure).',
                      })}
                    </p>
                  </div>
                )}

                {mode === 'profile' &&
                  (voiceProfiles.length === 0 ? (
                    <EmptyState
                      icon={<UserCheck size={18} />}
                      title={t('benchmarks.voiceArena.noProfilesTitle', {
                        defaultValue: 'No saved voice profiles yet',
                      })}
                      description={t('benchmarks.voiceArena.noProfilesDesc', {
                        defaultValue:
                          'Save a cloned or LoRA voice profile in TTS Settings / Voice Training, or switch to WAV mode.',
                      })}
                    />
                  ) : (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[var(--fg-dim)]">
                        {t('benchmarks.voiceArena.profileSelectLabel', {
                          defaultValue: 'Voice profile',
                        })}
                      </label>
                      <select
                        data-testid="voice-arena-profile-select"
                        value={selectedProfile?.id ?? ''}
                        onChange={(e) => setSelectedProfileId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[12px] text-[var(--fg)]"
                      >
                        {voiceProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.lora_path ? ' · LoRA' : ''}
                            {p.reference_audio_path ? ' · WAV' : ''}
                          </option>
                        ))}
                      </select>
                      {selectedProfile && (
                        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--fg-dim)]">
                          {selectedProfile.reference_audio_path && (
                            <button
                              type="button"
                              onClick={() =>
                                void playAudioFile(
                                  selectedProfile.reference_audio_path,
                                  'profile-ref'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--panel)] text-[var(--accent)] cursor-pointer"
                            >
                              {playingId === 'profile-ref' ? (
                                <Square size={10} />
                              ) : (
                                <Play size={10} />
                              )}
                              <span>
                                {t('benchmarks.voiceArena.playRefBtn', {
                                  defaultValue: 'Play ref',
                                })}
                              </span>
                            </button>
                          )}
                          {selectedProfile.lora_path && (
                            <span className="font-mono truncate">
                              LoRA: {selectedProfile.lora_path.split(/[\\/]/).pop()} (
                              {selectedProfile.lora_scale ?? 1})
                            </span>
                          )}
                        </div>
                      )}
                      <input
                        type="text"
                        value={stylePrompt}
                        onChange={(e) => setStylePrompt(e.target.value)}
                        placeholder={t('benchmarks.voiceArena.styleOverridePlaceholder', {
                          defaultValue: 'Optional style override...',
                        })}
                        className="w-full px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[11px] text-[var(--fg)]"
                      />
                    </div>
                  ))}

                {mode === 'lora' && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--fg-dim)]">
                        {t('benchmarks.voiceArena.loraPathLabel', {
                          defaultValue: 'Trained LoRA adapter (file or directory)',
                        })}
                      </label>
                      <input
                        type="text"
                        data-testid="voice-arena-lora-path-input"
                        value={loraPath}
                        onChange={(e) => setLoraPath(e.target.value)}
                        placeholder="D:/.../loras/voxcpm2/lora_weights.safetensors"
                        className="w-full px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[11px] font-mono text-[var(--fg)]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handlePickLora(false)}
                            className="btn-secondary !py-1 !px-2 text-[10.5px] flex items-center gap-1 cursor-pointer"
                          >
                            <Upload size={11} />
                            <span>
                              {t('benchmarks.voiceArena.pickFileBtn', { defaultValue: 'File' })}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePickLora(true)}
                            className="btn-secondary !py-1 !px-2 text-[10.5px] flex items-center gap-1 cursor-pointer"
                          >
                            <FolderOpen size={11} />
                            <span>
                              {t('benchmarks.voiceArena.pickFolderBtn', { defaultValue: 'Folder' })}
                            </span>
                          </button>
                        </div>
                        <div className="flex items-center gap-2 text-[10.5px] text-[var(--fg-dim)]">
                          <span>
                            {t('benchmarks.voiceArena.loraScaleLabel', {
                              defaultValue: 'Scale',
                            })}
                            : <strong className="text-[var(--fg)] tabular-nums">{loraScale.toFixed(2)}</strong>
                          </span>
                          <input
                            type="range"
                            data-testid="voice-arena-lora-scale-slider"
                            min={0.1}
                            max={1.5}
                            step={0.05}
                            value={loraScale}
                            onChange={(e) => setLoraScale(Number(e.target.value))}
                            className="w-24 accent-[var(--accent)]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Collapsed progressive disclosure for optional ref audio */}
                    <button
                      type="button"
                      onClick={() => setShowLoraRefDrawer((v) => !v)}
                      className="w-full flex items-center justify-between text-[11px] text-[var(--fg-dim)] hover:text-[var(--fg)] pt-1.5 border-t border-[var(--border)]/60 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1">
                        {showLoraRefDrawer ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        <span>
                          {t('benchmarks.voiceArena.optionalRefToggle', {
                            defaultValue: 'Optional reference WAV (LoRA + zero-shot)',
                          })}
                        </span>
                      </span>
                      {referenceAudioPath.trim() && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--c-new)]" aria-hidden="true" />
                      )}
                    </button>
                    {showLoraRefDrawer && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            data-testid="voice-arena-ref-audio-input"
                            value={referenceAudioPath}
                            onChange={(e) => setReferenceAudioPath(e.target.value)}
                            placeholder="D:/.../ref.wav"
                            className="flex-1 min-w-0 px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[11px] font-mono text-[var(--fg)]"
                          />
                          <button
                            type="button"
                            onClick={() => void handlePickReferenceAudio()}
                            className="btn-secondary !py-1 !px-2 text-[10.5px] cursor-pointer shrink-0"
                          >
                            {t('benchmarks.voiceArena.browseBtn', { defaultValue: 'Browse' })}
                          </button>
                          {referenceAudioPath.trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                void playAudioFile(referenceAudioPath.trim(), 'upload-ref')
                              }
                              className="btn-secondary !py-1 !px-2 text-[10.5px] cursor-pointer shrink-0"
                              title={t('benchmarks.voiceArena.playRefBtn', {
                                defaultValue: 'Play ref',
                              })}
                            >
                              {playingId === 'upload-ref' ? (
                                <Square size={11} />
                              ) : (
                                <Play size={11} />
                              )}
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          data-testid="voice-arena-ref-text-input"
                          value={referenceText}
                          onChange={(e) => setReferenceText(e.target.value)}
                          placeholder={t('benchmarks.voiceArena.refTextPlaceholder', {
                            defaultValue: 'Optional transcript of the reference clip...',
                          })}
                          className="w-full px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[11px] text-[var(--fg)]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {mode === 'upload' && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--fg-dim)]">
                        {t('benchmarks.voiceArena.refAudioLabel', {
                          defaultValue: 'Reference audio (WAV / MP3 / FLAC / OGG)',
                        })}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          data-testid="voice-arena-ref-audio-input"
                          value={referenceAudioPath}
                          onChange={(e) => setReferenceAudioPath(e.target.value)}
                          placeholder="D:/.../ref.wav"
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[11px] font-mono text-[var(--fg)]"
                        />
                        <button
                          type="button"
                          onClick={() => void handlePickReferenceAudio()}
                          className="btn-secondary !py-1 !px-2 text-[10.5px] flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Upload size={11} />
                          <span>
                            {t('benchmarks.voiceArena.browseBtn', { defaultValue: 'Browse' })}
                          </span>
                        </button>
                        {referenceAudioPath.trim() && (
                          <button
                            type="button"
                            onClick={() =>
                              void playAudioFile(referenceAudioPath.trim(), 'upload-ref')
                            }
                            className="btn-secondary !py-1 !px-2 text-[10.5px] cursor-pointer shrink-0"
                            title={t('benchmarks.voiceArena.playRefBtn', {
                              defaultValue: 'Play ref',
                            })}
                          >
                            {playingId === 'upload-ref' ? (
                              <Square size={11} />
                            ) : (
                              <Play size={11} />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      data-testid="voice-arena-ref-text-input"
                      value={referenceText}
                      onChange={(e) => setReferenceText(e.target.value)}
                      placeholder={t('benchmarks.voiceArena.refTextPlaceholder', {
                        defaultValue: 'Optional transcript of the reference clip...',
                      })}
                      className="w-full px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[11px] text-[var(--fg)]"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Shared test sentence */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label className="text-[11.5px] font-semibold text-[var(--fg-heading)]">
                  {t('benchmarks.voiceArena.stepPromptTitle', {
                    defaultValue: '2. Test line',
                  })}
                </label>
                <div className="flex flex-wrap gap-1">
                  {!isPolishUi && (
                    <button
                      type="button"
                      onClick={() => {
                        setLanguage('en');
                        setPromptText(EN_REFERENCE_BENCHMARK_SENTENCE);
                      }}
                      className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10px] text-[var(--fg)] cursor-pointer"
                    >
                      {t('benchmarks.voiceArena.presetEn', { defaultValue: 'EN Ref' })}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setLanguage('pl');
                      setPromptText(PL_BENCHMARK_SENTENCE);
                    }}
                    className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10px] text-[var(--fg)] cursor-pointer"
                  >
                    {t('benchmarks.voiceArena.presetPlHard', { defaultValue: 'PL Hard' })}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLanguage('pl');
                      setPromptText(PL_DIALOGUE_BENCHMARK_SENTENCE);
                    }}
                    className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10px] text-[var(--fg)] cursor-pointer"
                  >
                    {t('benchmarks.voiceArena.presetPlDialogue', { defaultValue: 'PL Dialogue' })}
                  </button>
                  {isPolishUi && (
                    <button
                      type="button"
                      onClick={() => {
                        setLanguage('en');
                        setPromptText(EN_REFERENCE_BENCHMARK_SENTENCE);
                      }}
                      className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10px] text-[var(--fg)] cursor-pointer"
                    >
                      {t('benchmarks.voiceArena.presetEn', { defaultValue: 'EN Ref' })}
                    </button>
                  )}
                </div>
              </div>
              <textarea
                data-testid="voice-arena-prompt-textarea"
                dir="auto"
                rows={3}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                className="w-full px-2.5 py-2 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[12px] text-[var(--fg)] leading-relaxed resize-y"
              />
            </div>

            {/* Collapsible Measurement Settings */}
            <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/35">
              <button
                type="button"
                data-testid="voice-arena-measure-toggle"
                onClick={() => setShowMeasureOptions((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[11px] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fg-heading)]">
                  <SlidersHorizontal size={12} className="text-[var(--fg-dim)]" />
                  <span>
                    {t('benchmarks.voiceArena.measureOptionsTitle', {
                      defaultValue: 'Measurement options',
                    })}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-[var(--fg-dim)]">
                  <span>{measureSummaryText}</span>
                  {showMeasureOptions ? <ChevronDown size={12} /> : <ChevronRight size={12} className="rtl:rotate-180" />}
                </span>
              </button>
              {showMeasureOptions && (
                <div className="px-3 pb-3 pt-1 space-y-2 border-t border-[var(--border)]/60">
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label className="space-y-1">
                      <span className="text-[var(--fg-dim)] block">
                        {t('benchmarks.voiceArena.langLabel', { defaultValue: 'Language' })}
                      </span>
                      <select
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                        className="w-full px-2 py-1 rounded border border-[var(--border)] bg-[var(--panel)] text-[11px] text-[var(--fg)]"
                      >
                        <option value="pl">pl</option>
                        <option value="en">en</option>
                        <option value="de">de</option>
                        <option value="ar">ar</option>
                        <option value="ja">ja</option>
                        <option value="zh">zh</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--fg-dim)] block">
                        {t('benchmarks.voiceArena.seedLabel', { defaultValue: 'Seed' })}
                      </span>
                      <input
                        type="text"
                        value={seedText}
                        onChange={(e) => setSeedText(e.target.value)}
                        placeholder="42"
                        className="w-full px-2 py-1 rounded border border-[var(--border)] bg-[var(--panel)] text-[11px] font-mono text-[var(--fg)] text-end"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[var(--fg-dim)]">
                      {t('benchmarks.voiceArena.verifyWhisperLabel', {
                        defaultValue: 'Verify WER (Whisper)',
                      })}
                    </span>
                    <Switch
                      checked={verifyWithWhisper}
                      disabled={running}
                      onChange={setVerifyWithWhisper}
                      aria-label={t('benchmarks.voiceArena.verifyWhisperLabel', {
                        defaultValue: 'Verify WER (Whisper)',
                      })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[var(--fg-dim)] inline-flex items-center gap-1">
                      <span>
                        {t('benchmarks.voiceArena.spkSimLabel', { defaultValue: 'SPK_SIM check' })}
                      </span>
                      <HelpTip
                        text={t('benchmarks.voiceArena.spkSimTooltip', {
                          defaultValue:
                            'Computes cosine speaker similarity vs the reference WAV using audio.cpp WeSpeaker (CC-BY-4.0 default).',
                        })}
                      />
                    </span>
                    <Switch
                      checked={measureSpeakerSimilarity}
                      disabled={running}
                      onChange={setMeasureSpeakerSimilarity}
                      aria-label={t('benchmarks.voiceArena.spkSimLabel', {
                        defaultValue: 'SPK_SIM check',
                      })}
                    />
                  </div>
                  {measureSpeakerSimilarity && !settings.ui?.commercial_safe_mode && (
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="text-[var(--fg-dim)]">
                        {t('benchmarks.voiceArena.spkModelLabel', { defaultValue: 'Embedder' })}
                      </span>
                      <select
                        value={speakerModelId}
                        onChange={(e) =>
                          setSpeakerModelId(
                            e.target.value as 'wespeaker-resnet34-lm' | 'redimnet2-plus-lmft'
                          )
                        }
                        className="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--panel)] text-[10.5px] text-[var(--fg)]"
                      >
                        <option value="wespeaker-resnet34-lm">WeSpeaker (CC-BY-4.0)</option>
                        <option value="redimnet2-plus-lmft">ReDimNet2+ (NC)</option>
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* RIGHT COLUMN — Step 2: Grouped models + sticky action bar */}
          <section className="lg:col-span-7 rounded-xl border border-[var(--border)] bg-[var(--panel)] flex flex-col overflow-hidden">
            {/* Search & scope toolbar */}
            <div className="p-3.5 pb-2.5 border-b border-[var(--border)]/60 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[var(--fg-heading)] inline-flex items-center gap-1.5">
                  <span>
                    {t('benchmarks.voiceArena.stepModelsTitle', {
                      defaultValue: '3. Choose models to compare',
                    })}
                  </span>
                  {groupedModels.incompatible.length > 0 && (
                    <span
                      className="text-[10px] font-normal text-[var(--fg-dim)] tabular-nums"
                      title={t('benchmarks.voiceArena.groupIncompatibleTitle', {
                        count: groupedModels.incompatible.length,
                        defaultValue: 'Unavailable for this mode / training-only ({{count}})',
                      })}
                    >
                      ({groupedModels.localReady.length + groupedModels.notInstalled.length}/{filteredModels.length} ·{' '}
                      {t('benchmarks.voiceArena.hiddenIncompatibleHint', {
                        count: groupedModels.incompatible.length,
                        defaultValue: `${groupedModels.incompatible.length} more in "Unavailable" below`,
                      })})
                    </span>
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[240px]">
                  {stats.tts !== stats.total && (
                    <div className="flex p-0.5 rounded-lg border border-[var(--border)] bg-[var(--control-bg)]">
                      <button
                        type="button"
                        data-testid="voice-arena-cat-tts"
                        onClick={() => setScopeTab('tts')}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer border ${
                          scopeTab === 'tts'
                            ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                            : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {t('benchmarks.voiceArena.catTts', { defaultValue: 'TTS' })} ({stats.tts})
                      </button>
                      <button
                        type="button"
                        data-testid="voice-arena-cat-all"
                        onClick={() => setScopeTab('all')}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer border ${
                          scopeTab === 'all'
                            ? 'bg-[var(--panel)] border-[var(--border-strong)] text-[var(--fg-heading)]'
                            : 'border-transparent text-[var(--fg-dim)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {t('benchmarks.voiceArena.catAllShort', { defaultValue: 'All' })} ({stats.total})
                      </button>
                    </div>
                  )}
                  <select
                    aria-label={t('benchmarks.voiceArena.sortLabel')}
                    data-testid="voice-arena-runner-sort-select"
                    value={runnerSortBy}
                    onChange={(e) => handleToggleRunnerSort(e.target.value as RunnerSortKey)}
                    className="px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--control-bg)] text-[10.5px] font-medium text-[var(--fg)] cursor-pointer"
                  >
                    <option value="default">{t('benchmarks.voiceArena.sortDefaultShort')}</option>
                    <option value="name">{t('benchmarks.voiceArena.sortName')}</option>
                    <option value="model-size">{t('benchmarks.voiceArena.sortSizeShort')}</option>
                    <option value="vram">{t('benchmarks.voiceArena.sortVram')}</option>
                    <option value="wer">WER</option>
                    <option value="spk">SIM</option>
                    <option value="rtf">{t('benchmarks.voiceArena.sortRtfShort')}</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowFilters((v) => !v)}
                    className={`btn-secondary !py-1 !px-2 text-[10.5px] inline-flex items-center gap-1 cursor-pointer ${
                      activeExtraFilterCount > 0 ? 'border-[var(--accent)]/60 text-[var(--fg)]' : ''
                    }`}
                  >
                    <Filter size={11} />
                    <span>
                      {t('benchmarks.voiceArena.filtersBtn', { defaultValue: 'Filters' })}
                      {activeExtraFilterCount > 0 ? ` (${activeExtraFilterCount})` : ''}
                    </span>
                  </button>
                  <div className="relative flex-1 min-w-[150px]">
                    <Search
                      size={12}
                      className="text-[var(--fg-dim)] absolute start-2 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                    <input
                      type="text"
                      data-testid="voice-arena-search-input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('benchmarks.voiceArena.searchPlaceholder', {
                        defaultValue: 'Filter...',
                      })}
                      className="ps-6 pe-2 py-1 rounded-md border border-[var(--border-strong)] bg-[var(--control-bg)] text-[11px] text-[var(--fg)] w-full"
                    />
                  </div>
                </div>
              </div>

              {showFilters && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {[
                    {
                      key: 'commercial',
                      active: commercialSafeOnly,
                      toggle: () => setCommercialSafeOnly((v) => !v),
                      label: t('benchmarks.voiceArena.filterCommercial', {
                        defaultValue: 'Commercial-safe',
                      }),
                    },
                    {
                      key: 'pl',
                      active: polishOnly,
                      toggle: () => setPolishOnly((v) => !v),
                      label: t('benchmarks.voiceArena.filterPolish', {
                        defaultValue: 'Polish native',
                      }),
                    },
                    {
                      key: 'lora',
                      active: runtimeLoraOnly,
                      toggle: () => setRuntimeLoraOnly((v) => !v),
                      label: t('benchmarks.voiceArena.filterRuntimeLora', {
                        defaultValue: 'Runtime LoRA',
                      }),
                    },
                    {
                      key: 'clone',
                      active: cloneOnly,
                      toggle: () => setCloneOnly((v) => !v),
                      label: t('benchmarks.voiceArena.filterClone', {
                        defaultValue: 'Voice cloning',
                      }),
                    },
                  ].map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.toggle}
                      className={`px-2 py-0.5 rounded-full border text-[10.5px] font-medium cursor-pointer transition-colors ${
                        chip.active
                          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg-heading)]'
                          : 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Automatic Polish readiness & scaling tier strip */}
              {(language.toLowerCase().startsWith('pl') || showcaseManifest) && (
                <div
                  data-testid="voice-arena-polish-summary"
                  className="pt-1.5 border-t border-[var(--border)]/45 flex flex-wrap items-center justify-between gap-2 text-[10px]"
                >
                  <span
                    className="font-semibold text-[var(--fg-dim)]"
                    title={t('benchmarks.voiceArena.plScalingHint')}
                  >
                    {t('benchmarks.voiceArena.plScalingTitle')}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        {
                          tier: 'strong' as const,
                          count: polishSummary.strong,
                          label: t('benchmarks.voiceArena.plTierStrong'),
                          tone: 'border-[var(--c-new)]/45 text-[var(--c-new)] bg-[var(--c-new)]/10',
                        },
                        {
                          tier: 'needs-training' as const,
                          count: polishSummary.needsTraining,
                          label: t('benchmarks.voiceArena.plTierNeedsTraining'),
                          tone: 'border-[var(--c-awaiting_permission)]/45 text-[var(--c-awaiting_permission)] bg-[var(--c-awaiting_permission)]/10',
                        },
                        {
                          tier: 'weak-base' as const,
                          count: polishSummary.weakBase,
                          label: t('benchmarks.voiceArena.plTierWeakBase'),
                          tone: 'border-[var(--c-errored)]/45 text-[var(--c-errored)] bg-[var(--c-errored)]/10',
                        },
                        {
                          tier: 'eos-collapse' as const,
                          count: polishSummary.eosCollapse,
                          label: t('benchmarks.voiceArena.plTierEosCollapse'),
                          tone: 'border-[var(--c-errored)]/60 text-[var(--c-errored)] bg-[var(--c-errored)]/15',
                        },
                      ] as const
                    )
                      .filter((item) => item.count > 0 || polishTierFilter === item.tier)
                      .map((item) => {
                        const active = polishTierFilter === item.tier;
                        return (
                          <button
                            key={item.tier}
                            type="button"
                            data-testid={`voice-arena-pl-tier-${item.tier}`}
                            onClick={() => setPolishTierFilter(active ? null : item.tier)}
                            className={`px-2 py-0.5 rounded-full border font-semibold cursor-pointer transition-opacity ${item.tone} ${
                              active ? 'ring-1 ring-[var(--accent)]' : 'opacity-85 hover:opacity-100'
                            }`}
                          >
                            {item.label} ({item.count})
                          </button>
                        );
                      })}
                    {polishTierFilter && (
                      <button
                        type="button"
                        onClick={() => setPolishTierFilter(null)}
                        className="px-1.5 py-0.5 text-[var(--fg-dim)] hover:text-[var(--fg)] underline cursor-pointer"
                      >
                        {t('benchmarks.voiceArena.plScalingFilterClear')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Grouped model cards */}
            <div className="p-3.5 pb-4 space-y-3 max-h-[26rem] overflow-y-auto">
              {/* Group 1: Local & ready */}
              <div className="space-y-1.5">
                <div
                  className={`flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wide ${
                    groupedModels.localReady.length > 0 ? 'text-[var(--c-new)]' : 'text-[var(--fg-dim)]'
                  }`}
                >
                  <span>
                    {t('benchmarks.voiceArena.groupReadyTitle', {
                      count: groupedModels.localReady.length,
                      defaultValue: 'Installed & ready ({{count}})',
                    })}
                  </span>
                </div>
                {groupedModels.localReady.length > 0 ? (
                  <div className="space-y-1.5">
                    {groupedModels.localReady.map((item) => renderModelRow(item))}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2 px-2.5 rounded-lg border border-dashed border-[var(--border)] text-[11px] text-[var(--fg-dim)]">
                    <span>
                      {allModels.some((m) => m.installed)
                        ? t('benchmarks.voiceArena.noLocalMatches', {
                            defaultValue:
                              'No locally installed models match this mode/filter yet. Expand the catalog below to inspect all models.',
                          })
                        : t('benchmarks.voiceArena.noModelsInstalledYet', {
                            defaultValue:
                              'No TTS models are installed on this PC yet. Download a model from the catalog below or Model Center.',
                          })}
                    </span>
                    {onOpenModelCenter && (
                      <button
                        type="button"
                        data-testid="voice-arena-open-model-center-btn"
                        onClick={onOpenModelCenter}
                        className="px-2.5 py-1 rounded-md bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] font-semibold text-[10.5px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen size={11} />
                        <span>
                          {t('benchmarks.voiceArena.openModelCenterBtn', {
                            defaultValue: 'Open Model Center',
                          })}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Group 2: Not installed (collapsible; collapsed by default when >= 1 local exists) */}
              {groupedModels.notInstalled.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[var(--border)]/50">
                  <button
                    type="button"
                    data-testid="voice-arena-toggle-not-installed"
                    onClick={() => setExpandNotInstalled(!isNotInstalledExpanded)}
                    className="w-full flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer py-0.5"
                  >
                    <span className="inline-flex items-center gap-1">
                      {isNotInstalledExpanded ? (
                        <ChevronDown size={13} />
                      ) : (
                        <ChevronRight size={13} />
                      )}
                      <span>
                        {t('benchmarks.voiceArena.groupNotInstalledTitle', {
                          count: groupedModels.notInstalled.length,
                          defaultValue: 'Catalog — not installed ({{count}})',
                        })}
                      </span>
                    </span>
                  </button>
                  {isNotInstalledExpanded && (
                    <div className="space-y-1.5">
                      {groupedModels.notInstalled.map((item) => renderModelRow(item, true))}
                    </div>
                  )}
                </div>
              )}

              {/* Group 3: Incompatible / training-only (collapsed by default) */}
              {groupedModels.incompatible.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[var(--border)]/50">
                  <button
                    type="button"
                    data-testid="voice-arena-toggle-incompatible"
                    onClick={() => setExpandIncompatible((v) => !v)}
                    className="w-full flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wide text-[var(--fg-dim)]/80 hover:text-[var(--fg)] cursor-pointer py-0.5"
                  >
                    <span className="inline-flex items-center gap-1">
                      {expandIncompatible ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      <span>
                        {t('benchmarks.voiceArena.groupIncompatibleTitle', {
                          count: groupedModels.incompatible.length,
                          defaultValue: 'Unavailable for this mode / training-only ({{count}})',
                        })}
                      </span>
                    </span>
                  </button>
                  {expandIncompatible && (
                    <div className="space-y-1.5">
                      {groupedModels.incompatible.map((item) => renderModelRow(item, true))}
                    </div>
                  )}
                </div>
              )}

              {filteredModels.length === 0 && (
                <p className="py-6 text-center text-[12px] text-[var(--fg-dim)]">
                  {t('benchmarks.voiceArena.noMatch', {
                    defaultValue: 'No models match the active filters.',
                  })}
                </p>
              )}
            </div>

            {/* Unified action footer directly attached to the model list */}
            <div className="px-3.5 py-2.5 border-t border-[var(--border)] bg-[var(--control-bg)]/45 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-dim)]">
                <span className="font-medium text-[var(--fg)] tabular-nums">
                  {t('benchmarks.voiceArena.selectedCounter', {
                    count: selectedRunnableCount,
                    defaultValue: 'Selected: {{count}}',
                  })}
                </span>
                <button
                  type="button"
                  onClick={handleSelectVisibleReady}
                  disabled={running || groupedModels.localReady.length === 0}
                  className="hover:text-[var(--fg)] underline-offset-2 hover:underline cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                >
                  {t('benchmarks.voiceArena.selectRunnableBtn', { defaultValue: 'Select ready' })}
                </button>
                <span aria-hidden="true" className="opacity-35">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedKeys(new Set())}
                  disabled={running || selectedRunnableCount === 0}
                  className="hover:text-[var(--fg)] underline-offset-2 hover:underline cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                >
                  {t('benchmarks.voiceArena.clearSelectionBtn', { defaultValue: 'Clear' })}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {playableKeys.length >= 2 && (
                  <button
                    type="button"
                    data-testid="voice-arena-blind-ab-btn"
                    disabled={running}
                    onClick={handleStartBlindRound}
                    className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <EyeOff size={12} />
                    <span>
                      {t('benchmarks.voiceArena.blindAbBtn', { defaultValue: 'Blind A/B' })}
                    </span>
                  </button>
                )}
                {hasResults && (
                  <button
                    type="button"
                    data-testid="voice-arena-export-json-btn"
                    onClick={handleExportJson}
                    className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={12} />
                    <span>
                      {t('benchmarks.voiceArena.exportJsonBtn', { defaultValue: 'JSON' })}
                    </span>
                  </button>
                )}
                {running ? (
                  <button
                    type="button"
                    data-testid="voice-arena-stop-btn"
                    onClick={handleStop}
                    className="px-3 py-1.5 rounded-lg border border-[var(--c-errored)] bg-[var(--c-errored)]/15 text-[var(--c-errored)] text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Square size={12} />
                    <span>{t('benchmarks.voiceArena.stopBtn', { defaultValue: 'Stop' })}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="voice-arena-run-btn"
                    disabled={selectedRunnableCount === 0 || !promptText.trim()}
                    onClick={() => void handleRunSelected()}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11.5px] font-semibold flex items-center gap-1.5 disabled:opacity-100 disabled:bg-[var(--control-bg)] disabled:text-[var(--fg-dim)] disabled:border disabled:border-[var(--border-strong)] cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Play size={12} />
                    <span>
                      {selectedRunnableCount === 1
                        ? t('benchmarks.voiceArena.runSingleBtn', {
                            defaultValue: 'Generate sample (1)',
                          })
                        : t('benchmarks.voiceArena.runSelectedBtn', {
                            count: selectedRunnableCount,
                            defaultValue: 'Compare selected ({{count}})',
                          })}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Pinned Side-by-Side A/B Strip (shown only after results exist) */}
        {(pinA || pinB) && (
          <section
            data-testid="voice-arena-ab-strip"
            className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/6 p-3 grid grid-cols-1 md:grid-cols-3 gap-3 items-center"
          >
            {[
              { slot: 'A' as const, model: pinA, res: resA },
              { slot: 'B' as const, model: pinB, res: resB },
            ].map(({ slot, model, res }) => (
              <div
                key={slot}
                className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase text-[var(--accent)]">
                    {slot}
                  </div>
                  <div className="text-[12px] font-semibold text-[var(--fg-heading)] truncate">
                    {model?.label ?? '—'}
                  </div>
                  <div className="text-[10.5px] font-mono text-[var(--fg-dim)] tabular-nums">
                    {res?.status === 'ok'
                      ? `${res.wallMs}ms · RTF ${res.rtf ?? '—'}${typeof res.speakerSimilarityPct === 'number' ? ` · SIM ${res.speakerSimilarityPct}%` : ''}${typeof res.werPct === 'number' ? ` · WER ${res.werPct}%` : ''}`
                      : '—'}
                  </div>
                </div>
                {res?.status === 'ok' && res.audioFile && (
                  <button
                    type="button"
                    onClick={() => void playAudioFile(res.audioFile as string, `pin-${slot}`)}
                    className="btn-secondary !py-1 !px-2 text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {playingId === `pin-${slot}` ? <Square size={11} /> : <Play size={11} />}
                    <span>{slot}</span>
                  </button>
                )}
              </div>
            ))}
            <div className="text-[11px] text-[var(--fg-dim)] space-y-0.5 font-mono tabular-nums">
              <div className="text-[10px] font-sans font-semibold text-[var(--fg-heading)]">
                {t('benchmarks.voiceArena.abDeltaTitle', { defaultValue: 'Delta (B − A)' })}
              </div>
              <div>
                RTF: {formatDelta(resA?.rtf, resB?.rtf, '', 2)} · DSP:{' '}
                {formatDelta(resA?.acousticScore, resB?.acousticScore, '', 1)}
              </div>
              <div>
                SIM: {formatDelta(resA?.speakerSimilarityPct, resB?.speakerSimilarityPct, '%', 1)} ·
                WER: {formatDelta(resA?.werPct, resB?.werPct, '%', 0)}
              </div>
            </div>
          </section>
        )}

        {/* Blind A/B Audition Panel */}
        {blindRound && blindRound.length >= 2 && (
          <section
            data-testid="voice-arena-blind-panel"
            className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--fg-heading)]">
                {t('benchmarks.voiceArena.blindAbTitle', {
                  defaultValue: 'Blind A/B Voice Audition',
                })}
              </span>
              <span className="text-[10.5px] text-[var(--fg-dim)]">
                {blindRevealed
                  ? t('benchmarks.voiceArena.blindRevealed', {
                      defaultValue: 'Models revealed — vote recorded.',
                    })
                  : t('benchmarks.voiceArena.blindHint', {
                      defaultValue: 'Listen to shuffled outputs and vote for the best voice.',
                    })}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {blindRound.map((cand) => {
                const isWinner = blindRevealed && blindWinner === cand.key;
                const modelLabel = allModels.find((m) => m.key === cand.key)?.label ?? cand.key;
                return (
                  <div
                    key={cand.label}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                      isWinner
                        ? 'border-[var(--c-new)] bg-[var(--c-new)]/10'
                        : 'border-[var(--border)] bg-[var(--control-bg)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void playAudioFile(cand.audioFile, `blind-${cand.label}`)}
                      className="inline-flex items-center gap-1 text-[var(--accent)] cursor-pointer"
                    >
                      {playingId === `blind-${cand.label}` ? (
                        <Square size={11} />
                      ) : (
                        <Play size={11} />
                      )}
                      <span className="font-medium">{cand.label}</span>
                    </button>
                    {blindRevealed ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[var(--fg)]">
                        {isWinner && <Trophy size={11} className="text-[var(--c-new)]" />}
                        {modelLabel}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleVoteBlind(cand)}
                        className="px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] hover:bg-[var(--panel-hover)] text-[10px] text-[var(--fg)] cursor-pointer"
                      >
                        {t('benchmarks.voiceArena.pickWinnerBtn', { defaultValue: 'Pick' })}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        </>
        )}
      </div>
    );
  }
);
