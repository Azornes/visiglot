import React, { useState, useMemo, useCallback } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Check,
  Cpu,
  Eye,
  Gamepad2,
  Globe,
  Layers,
  Lock,
  Monitor,
  Play,
  Radar,
  Search,
  Sliders,
  Smartphone,
  Sparkles,
  Subtitles,
  Target,
  Zap,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowUpDown,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { AppSettings } from '../../types';
import { api } from '../../api/tauri';
import { logger } from '../../services/logger';
import { soundEffects } from '../../utils/soundEffects';
import { EngineIcon } from '../common/EngineIcons';
import {
  BENCHMARK_USE_CASES,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  VISUAL_BENCHMARK_SCENES,
  TRANSLATION_BENCHMARK_CORPUS,
  evaluateOverlayAndGhosting,
  evaluateTranslationSample,
  getTopEnginesForUseCase,
  runLocalBenchmarkSuite,
  type BenchmarkUseCaseId,
  type LiveBenchmarkRunSummary,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';
import {
  EngineRadarChart,
  LatencyQualityScatterChart,
  getSeriesColor,
} from './BenchmarkCharts';
import {
  OverlayInspectorCanvas,
  type InspectorLayerMode,
} from './OverlayInspectorCanvas';

export interface BenchmarkViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type BenchmarkSubTab = 'advisor' | 'charts' | 'inspector' | 'runner';
type MatrixDomainMode = 'ocr' | 'translator';

export const BenchmarkView: React.FC<BenchmarkViewProps> = ({
  settings,
  onUpdateSettings,
  onShowToast,
}) => {
  const { t } = useTranslation();

  const [activeSubTab, setActiveSubTab] = useState<BenchmarkSubTab>('advisor');
  const [selectedUseCaseId, setSelectedUseCaseId] =
    useState<BenchmarkUseCaseId>('inplace_game_hud');

  // Charts & Matrix states
  const [matrixMode, setMatrixMode] = useState<MatrixDomainMode>('ocr');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortColumn, setSortColumn] = useState<string>('overallScore');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [comparedOcrIds, setComparedOcrIds] = useState<string[]>([
    'pp_ocrv6',
    'windows_ocr',
    'tesseract',
  ]);
  const [comparedTranslatorIds, setComparedTranslatorIds] = useState<string[]>([
    'DeepL',
    'GoogleFree',
    'papago',
    'transmart',
  ]);

  // Visual Overlay & Ghosting Inspector states
  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    VISUAL_BENCHMARK_SCENES[0].id
  );
  const [inspectorOcrId, setInspectorOcrId] = useState<string>(
    settings.ocr.active_engine || 'pp_ocrv6'
  );
  const [inspectorTranslatorId, setInspectorTranslatorId] = useState<string>(
    settings.translation.active_provider &&
      settings.translation.active_provider !== 'Disabled'
      ? settings.translation.active_provider
      : 'DeepL'
  );
  const [layerMode, setLayerMode] = useState<InspectorLayerMode>('final_overlay');
  const [fontSizeOffset, setFontSizeOffset] = useState<number>(0);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  // Live Benchmark Runner states
  const [isRunningLive, setIsRunningLive] = useState<boolean>(false);
  const [liveSummary, setLiveSummary] = useState<LiveBenchmarkRunSummary | null>(() =>
    runLocalBenchmarkSuite(settings.translation.active_provider || 'GoogleFree')
  );
  const [selectedCorpusSampleId, setSelectedCorpusSampleId] = useState<string>(
    TRANSLATION_BENCHMARK_CORPUS[0].id
  );

  const selectedUseCase = useMemo(
    () =>
      BENCHMARK_USE_CASES.find((u) => u.id === selectedUseCaseId) ||
      BENCHMARK_USE_CASES[0],
    [selectedUseCaseId]
  );

  const useCaseRanking = useMemo(
    () => getTopEnginesForUseCase(selectedUseCaseId),
    [selectedUseCaseId]
  );

  const selectedScene = useMemo(
    () =>
      VISUAL_BENCHMARK_SCENES.find((s) => s.id === selectedSceneId) ||
      VISUAL_BENCHMARK_SCENES[0],
    [selectedSceneId]
  );

  const inspectorEvaluation = useMemo(
    () =>
      evaluateOverlayAndGhosting(
        selectedScene,
        inspectorOcrId,
        inspectorTranslatorId,
        fontSizeOffset
      ),
    [selectedScene, inspectorOcrId, inspectorTranslatorId, fontSizeOffset]
  );

  const activeBlockEval = useMemo(() => {
    if (selectedBlockId) {
      const found = inspectorEvaluation.blocks.find(
        (b) => b.blockId === selectedBlockId
      );
      if (found) return found;
    }
    return inspectorEvaluation.blocks[0] || null;
  }, [inspectorEvaluation, selectedBlockId]);

  const handleApplyCombo = useCallback(
    (ocrId: string, translatorId: string) => {
      const updated: AppSettings = {
        ...settings,
        ocr: {
          ...settings.ocr,
          active_engine: ocrId,
          windows_local: ocrId === 'windows_ocr',
          google_free: ocrId === 'google_free',
          tesseract: ocrId === 'tesseract',
          rapid_ocr: ocrId === 'rapid_ocr',
          mirage_ocr: ocrId === 'mirage_ocr',
          pp_ocrv6: ocrId === 'pp_ocrv6',
          pp_doclayout: ocrId === 'pp_doclayout',
          baidu: ocrId === 'baidu',
          capture2text: ocrId === 'capture2text',
        },
        translation: {
          ...settings.translation,
          active_provider: translatorId,
        },
      };
      onUpdateSettings(updated);
      soundEffects.playSuccessChime();
      logger.info(
        'Benchmark',
        `Zastosowano rekomendowany zestaw: OCR=${ocrId}, Translator=${translatorId}`
      );
      onShowToast?.(
        t('benchmarks.appliedComboToast', {
          defaultValue: `Aktywowano zestaw: ${ocrId} + ${translatorId}`,
          ocr: ocrId,
          translator: translatorId,
        }),
        'success'
      );
    },
    [settings, onUpdateSettings, onShowToast, t]
  );

  const toggleComparedOcr = (id: string) => {
    setComparedOcrIds((prev) => {
      if (prev.includes(id)) {
        return prev.length <= 1 ? prev : prev.filter((item) => item !== id);
      }
      const next = [...prev, id];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  };

  const toggleComparedTranslator = (id: string) => {
    setComparedTranslatorIds((prev) => {
      if (prev.includes(id)) {
        return prev.length <= 1 ? prev : prev.filter((item) => item !== id);
      }
      const next = [...prev, id];
      return next.length > 4 ? next.slice(next.length - 4) : next;
    });
  };

  const handleRunLiveBenchmark = async () => {
    setIsRunningLive(true);
    try {
      const activeProvider =
        settings.translation.active_provider &&
        settings.translation.active_provider !== 'Disabled'
          ? settings.translation.active_provider
          : 'GoogleFree';

      const baseSummary = runLocalBenchmarkSuite(activeProvider);

      // Test live translation via Tauri / Web fallback API
      const testSample = TRANSLATION_BENCHMARK_CORPUS[0];
      const tStart = performance.now();
      let liveSampleOutput = '';
      let liveScore = 0;

      try {
        liveSampleOutput = await api.translateText(
          testSample.sourceText,
          'en',
          'pl',
          activeProvider
        );
        const evalRes = evaluateTranslationSample(
          liveSampleOutput,
          testSample,
          activeProvider
        );
        liveScore = evalRes.compositeScore;
      } catch {
        liveSampleOutput =
          testSample.engineOutputs[activeProvider] ||
          testSample.referenceTranslation;
        const evalRes = evaluateTranslationSample(
          liveSampleOutput,
          testSample,
          activeProvider
        );
        liveScore = evalRes.compositeScore;
      }

      const liveLatencyMs = Math.max(1, Math.round(performance.now() - tStart));
      const fullSummary: LiveBenchmarkRunSummary = {
        ...baseSummary,
        liveTranslatorTested: {
          provider: activeProvider,
          latencyMs: liveLatencyMs,
          sampleOutput: liveSampleOutput,
          score: liveScore,
        },
      };

      setLiveSummary(fullSummary);
      soundEffects.playSuccessChime();
      logger.info(
        'Benchmark',
        `Zakończono lokalny benchmark (${fullSummary.totalScenesEvaluated} scen, ${fullSummary.totalDurationMs} ms)`
      );
      onShowToast?.(
        t('benchmarks.liveRunCompletedToast', {
          defaultValue: `Benchmark zakończony w ${fullSummary.totalDurationMs} ms`,
        }),
        'success'
      );
    } finally {
      setIsRunningLive(false);
    }
  };

  const getUseCaseIcon = (iconName: string, size = 16) => {
    switch (iconName) {
      case 'Gamepad2':
        return <Gamepad2 size={size} />;
      case 'BookOpen':
        return <BookOpen size={size} />;
      case 'Sparkles':
        return <Sparkles size={size} />;
      case 'Smartphone':
        return <Smartphone size={size} />;
      case 'Monitor':
        return <Monitor size={size} />;
      case 'Layers':
        return <Layers size={size} />;
      case 'Subtitles':
        return <Subtitles size={size} />;
      case 'Cpu':
        return <Cpu size={size} />;
      case 'Lock':
        return <Lock size={size} />;
      default:
        return <Globe size={size} />;
    }
  };

  const getScoreCellColor = (score: number): string => {
    if (score >= 94)
      return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/35';
    if (score >= 88) return 'bg-sky-500/20 text-sky-400 border-sky-500/35';
    if (score >= 78)
      return 'bg-amber-500/20 text-amber-400 border-amber-500/35';
    return 'bg-red-500/20 text-red-400 border-red-500/35';
  };

  // Filtered & sorted OCR or Translator list for Heatmap Matrix
  const filteredOcrList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return OCR_ENGINE_BENCHMARKS.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.id.toLowerCase().includes(q))
        return false;
      return true;
    }).sort((a, b) => {
      const getVal = (item: OcrEngineBenchmarkProfile) => {
        if (sortColumn === 'avgLatencyMs') return item.avgLatencyMs;
        if (sortColumn in item.scores) {
          return item.scores[sortColumn as keyof OcrEngineBenchmarkProfile['scores']];
        }
        return item.overallScore;
      };
      const diff = getVal(a) - getVal(b);
      return sortAsc ? diff : -diff;
    });
  }, [categoryFilter, searchQuery, sortColumn, sortAsc]);

  const filteredTranslatorList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TRANSLATOR_ENGINE_BENCHMARKS.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (
        q &&
        !e.name.toLowerCase().includes(q) &&
        !e.id.toLowerCase().includes(q) &&
        !e.specialization.toLowerCase().includes(q)
      )
        return false;
      return true;
    }).sort((a, b) => {
      const getVal = (item: TranslatorEngineBenchmarkProfile) => {
        if (sortColumn === 'avgLatencyMs') return item.avgLatencyMs;
        if (sortColumn in item.scores) {
          return item.scores[
            sortColumn as keyof TranslatorEngineBenchmarkProfile['scores']
          ];
        }
        return item.overallScore;
      };
      const diff = getVal(a) - getVal(b);
      return sortAsc ? diff : -diff;
    });
  }, [categoryFilter, searchQuery, sortColumn, sortAsc]);

  const handleSort = (col: string) => {
    if (sortColumn === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortColumn(col);
      setSortAsc(col === 'avgLatencyMs');
    }
  };

  // Build Radar chart series
  const radarAxes =
    matrixMode === 'ocr'
      ? [
          'Tekst (100-CER)',
          'Ramki (IoU)',
          'Brak Przebijania',
          'Układ (Layout)',
          'Azjatyckie CJK',
          'Szybkość Live',
        ]
      : [
          'Jakość Dialogów',
          'Terminologia',
          'Zwięzłość HUD',
          'Tagi ASS/SRT',
          'Języki CJK',
          'Szybkość Live',
        ];

  const radarSeries = useMemo(() => {
    if (matrixMode === 'ocr') {
      return comparedOcrIds
        .map((id, idx) => {
          const found = OCR_ENGINE_BENCHMARKS.find((e) => e.id === id);
          if (!found) return null;
          return {
            id: found.id,
            name: found.name,
            color: getSeriesColor(idx),
            values: [
              found.scores.textAccuracy,
              found.scores.boundsIoU,
              found.scores.ghostingFree,
              found.scores.layoutFit,
              found.scores.cjkSupport,
              found.scores.speedScore,
            ],
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
    }

    return comparedTranslatorIds
      .map((id, idx) => {
        const found = TRANSLATOR_ENGINE_BENCHMARKS.find((e) => e.id === id);
        if (!found) return null;
        return {
          id: found.id,
          name: found.name,
          color: getSeriesColor(idx),
          values: [
            found.scores.contextualQuality,
            found.scores.domainTerminology,
            found.scores.hudLengthFit,
            found.scores.formattingPreservation,
            found.scores.asianLanguages,
            found.scores.speedScore,
          ],
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [matrixMode, comparedOcrIds, comparedTranslatorIds]);

  const scatterPoints = useMemo(() => {
    if (matrixMode === 'ocr') {
      return OCR_ENGINE_BENCHMARKS.map((e) => ({
        id: e.id,
        name: e.name,
        latencyMs: e.avgLatencyMs,
        score: e.overallScore,
        category: e.category,
        isSelected: comparedOcrIds.includes(e.id),
      }));
    }
    return TRANSLATOR_ENGINE_BENCHMARKS.map((e) => ({
      id: e.id,
      name: e.name,
      latencyMs: e.avgLatencyMs,
      score: e.overallScore,
      category: e.category,
      isSelected: comparedTranslatorIds.includes(e.id),
    }));
  }, [matrixMode, comparedOcrIds, comparedTranslatorIds]);

  const selectedCorpusSample = useMemo(
    () =>
      TRANSLATION_BENCHMARK_CORPUS.find((s) => s.id === selectedCorpusSampleId) ||
      TRANSLATION_BENCHMARK_CORPUS[0],
    [selectedCorpusSampleId]
  );

  const corpusSampleEvaluations = useMemo(() => {
    return Object.entries(selectedCorpusSample.engineOutputs)
      .map(([engineId, text]) =>
        evaluateTranslationSample(text, selectedCorpusSample, engineId)
      )
      .sort((a, b) => b.compositeScore - a.compositeScore);
  }, [selectedCorpusSample]);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[var(--bg)] text-[var(--fg)] p-4 md:p-5 flex flex-col gap-4 select-none">
      {/* Header Banner */}
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0">
            <BarChart3 size={22} />
          </div>
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[16px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.title', {
                  defaultValue:
                    'Centrum Benchmarków i Porównywarka Silników (OCR, Układ In-Place & Translatory)',
                })}
              </h1>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 uppercase">
                {OCR_ENGINE_BENCHMARKS.length} OCR •{' '}
                {TRANSLATOR_ENGINE_BENCHMARKS.length} Tłumaczy •{' '}
                {VISUAL_BENCHMARK_SCENES.length} Scen In-Place
              </span>
            </div>
            <p className="text-[12px] text-[var(--fg-dim)] leading-relaxed">
              {t('benchmarks.subtitle', {
                defaultValue:
                  'Sprawdź, który silnik najlepiej radzi sobie w konkretnych zastosowaniach: od precyzji nakładania tekstu (solveBlockLayout) i wymazywania cieni 3D bez przebijania oryginału, po tłumaczenie Mangi, Manhua i napisów ASS.',
              })}
            </p>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5 bg-[var(--control-bg)] p-1 rounded-xl border border-[var(--border)] shrink-0"
          role="tablist"
          aria-label="Sekcje modułu benchmarków"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'advisor'}
            data-testid="benchmark-tab-advisor"
            onClick={() => setActiveSubTab('advisor')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'advisor'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Award size={14} />
            <span>
              {t('benchmarks.tabs.advisor', {
                defaultValue: 'Doradca i Podium Zadań',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'charts'}
            data-testid="benchmark-tab-charts"
            onClick={() => setActiveSubTab('charts')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'charts'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Radar size={14} />
            <span>
              {t('benchmarks.tabs.charts', {
                defaultValue: 'Wykresy i Macierz Zadań',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'inspector'}
            data-testid="benchmark-tab-inspector"
            onClick={() => setActiveSubTab('inspector')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'inspector'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Eye size={14} />
            <span>
              {t('benchmarks.tabs.inspector', {
                defaultValue: 'Inspektor Nakładania i Przebijania',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'runner'}
            data-testid="benchmark-tab-runner"
            onClick={() => setActiveSubTab('runner')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'runner'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Play size={14} />
            <span>
              {t('benchmarks.tabs.runner', {
                defaultValue: 'Tester na Żywo i Korpus',
              })}
            </span>
          </button>
        </div>
      </div>

      {/* ===================================================================
          TAB 1: DORADCA I PODIUM ZADAŃ (USE-CASE ADVISOR & PODIUM)
      =================================================================== */}
      {activeSubTab === 'advisor' && (
        <div className="flex flex-col gap-4">
          {/* Use Case Grid Selector */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target size={16} className="text-[var(--accent)]" />
                <h2 className="text-[13px] font-bold text-[var(--fg-heading)]">
                  {t('benchmarks.selectUseCaseTitle', {
                    defaultValue:
                      '1. Wybierz zadanie lub scenariusz, aby zobaczyć najlepsze silniki:',
                  })}
                </h2>
              </div>
              <span className="text-[11px] text-[var(--fg-dim)]">
                {t('benchmarks.activeConfigLabel', {
                  defaultValue: 'Aktualnie w aplikacji:',
                })}{' '}
                <strong className="text-[var(--fg-heading)] font-mono">
                  {settings.ocr.active_engine || 'windows_ocr'} +{' '}
                  {settings.translation.active_provider || 'GoogleFree'}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {BENCHMARK_USE_CASES.map((uc) => {
                const isSelected = uc.id === selectedUseCaseId;
                return (
                  <button
                    key={uc.id}
                    type="button"
                    data-testid={`usecase-btn-${uc.id}`}
                    onClick={() => setSelectedUseCaseId(uc.id)}
                    className={`p-2.5 rounded-xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--fg-heading)] shadow-xs'
                        : 'bg-[var(--control-bg)]/60 border-[var(--border)] text-[var(--fg)] hover:bg-[var(--panel-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`p-1.5 rounded-lg ${
                          isSelected
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--panel)] text-[var(--accent)]'
                        }`}
                      >
                        {getUseCaseIcon(uc.iconName, 14)}
                      </span>
                      <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)]">
                        #{uc.recommendedTranslatorIds[0]}
                      </span>
                    </div>
                    <span className="text-[11.5px] font-bold leading-snug line-clamp-2">
                      {t(uc.titleKey, { defaultValue: uc.defaultTitle })}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Use Case Details & Recommended Combo Banner */}
          {useCaseRanking.ocrRanked[0] && useCaseRanking.translatorRanked[0] && (
            <div className="bg-[var(--panel)] border border-[var(--border-strong)] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-col gap-1.5 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    {t('benchmarks.bestComboBadge', {
                      defaultValue: 'REKOMENDOWANY ZESTAW #1 DLA TEGO ZADANIA',
                    })}
                  </span>
                  <h3 className="text-[15px] font-bold text-[var(--fg-heading)]">
                    {t(selectedUseCase.titleKey, {
                      defaultValue: selectedUseCase.defaultTitle,
                    })}
                  </h3>
                </div>
                <p className="text-[12px] text-[var(--fg-dim)] leading-relaxed">
                  {t(selectedUseCase.descriptionKey, {
                    defaultValue: selectedUseCase.defaultDescription,
                  })}
                </p>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {selectedUseCase.keyMetrics.map((m) => (
                    <span
                      key={m}
                      className="text-[10.5px] font-medium px-2 py-0.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]"
                    >
                      ✓ {m}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-[var(--control-bg)]/80 border border-[var(--border)] rounded-xl p-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center">
                    <EngineIcon
                      id={useCaseRanking.ocrRanked[0].engine.id}
                      size={20}
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase font-mono text-[var(--fg-dim)]">
                      Najlepszy OCR ({useCaseRanking.ocrRanked[0].taskScore}/100)
                    </span>
                    <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                      {useCaseRanking.ocrRanked[0].engine.name}
                    </span>
                  </div>
                </div>

                <span className="text-[var(--fg-dim)] font-bold text-center">
                  +
                </span>

                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center">
                    <EngineIcon
                      id={useCaseRanking.translatorRanked[0].engine.id}
                      size={20}
                    />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase font-mono text-[var(--fg-dim)]">
                      Najlepszy Tłumacz (
                      {useCaseRanking.translatorRanked[0].taskScore}/100)
                    </span>
                    <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                      {useCaseRanking.translatorRanked[0].engine.name}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="apply-recommended-combo-btn"
                  onClick={() =>
                    handleApplyCombo(
                      useCaseRanking.ocrRanked[0].engine.id,
                      useCaseRanking.translatorRanked[0].engine.id
                    )
                  }
                  className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-[12px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-xs"
                >
                  <Zap size={14} />
                  <span>
                    {t('benchmarks.applyComboBtn', {
                      defaultValue: 'Aktywuj ten zestaw',
                    })}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Two-Column Podium: Top 4 OCR Engines vs Top 4 Translator Engines */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* OCR Podium Column */}
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Eye size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                    {t('benchmarks.topOcrForTask', {
                      defaultValue: 'Ranking Silników OCR w tym zadaniu',
                    })}
                  </h3>
                </div>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  Tekst • Ramki IoU • Brak Przebijania
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                {useCaseRanking.ocrRanked.slice(0, 4).map((item, idx) => {
                  const { engine, taskScore } = item;
                  const isCurrent =
                    (settings.ocr.active_engine || 'windows_ocr') === engine.id;
                  return (
                    <div
                      key={engine.id}
                      className="bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg font-mono font-bold text-[11px] flex items-center justify-center shrink-0 ${
                              idx === 0
                                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                                : 'bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                            <EngineIcon id={engine.id} size={16} />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12.5px] font-bold text-[var(--fg-heading)] truncate">
                                {engine.name}
                              </span>
                              <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)]">
                                {engine.badge}
                              </span>
                              {isCurrent && (
                                <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                  AKTYWNY
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] text-[var(--fg-dim)]">
                              Opóźnienie P50: ~{engine.avgLatencyMs} ms • Ramki
                              IoU: {engine.scores.boundsIoU}% • Czysty Inpainting:{' '}
                              {engine.scores.ghostingFree}%
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-1 rounded-lg font-mono font-bold text-[12px] border ${getScoreCellColor(
                              taskScore
                            )}`}
                          >
                            {taskScore} pkt
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-[var(--fg)] flex flex-col gap-1 pl-1">
                        {engine.bestFor.slice(0, 2).map((point, pIdx) => (
                          <div key={pIdx} className="flex items-start gap-1.5">
                            <Check
                              size={12}
                              className="text-emerald-400 shrink-0 mt-0.5"
                            />
                            <span>{point}</span>
                          </div>
                        ))}
                        {engine.weaknesses[0] && (
                          <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
                            <AlertTriangle
                              size={11}
                              className="text-amber-400 shrink-0 mt-0.5"
                            />
                            <span>{engine.weaknesses[0]}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Translator Podium Column */}
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Globe size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                    {t('benchmarks.topTranslatorsForTask', {
                      defaultValue: 'Ranking Silników Tłumaczy w tym zadaniu',
                    })}
                  </h3>
                </div>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  Jakość • Terminologia • Dopasowanie HUD
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                {useCaseRanking.translatorRanked.slice(0, 4).map((item, idx) => {
                  const { engine, taskScore } = item;
                  const isCurrent =
                    (settings.translation.active_provider || 'GoogleFree')
                      .toLowerCase()
                      .replace(/^dynamic:/, '') === engine.id.toLowerCase();
                  return (
                    <div
                      key={engine.id}
                      className="bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg font-mono font-bold text-[11px] flex items-center justify-center shrink-0 ${
                              idx === 0
                                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                                : 'bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                            <EngineIcon id={engine.id} size={16} />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[12.5px] font-bold text-[var(--fg-heading)] truncate">
                                {engine.name}
                              </span>
                              <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)]">
                                {engine.badge}
                              </span>
                              {isCurrent && (
                                <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                  AKTYWNY
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] text-[var(--fg-dim)] truncate">
                              {engine.specialization} • ~{engine.avgLatencyMs} ms
                              • HUD Fit: {engine.scores.hudLengthFit}%
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-1 rounded-lg font-mono font-bold text-[12px] border ${getScoreCellColor(
                              taskScore
                            )}`}
                          >
                            {taskScore} pkt
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-[var(--fg)] flex flex-col gap-1 pl-1">
                        {engine.bestFor.slice(0, 2).map((point, pIdx) => (
                          <div key={pIdx} className="flex items-start gap-1.5">
                            <Check
                              size={12}
                              className="text-emerald-400 shrink-0 mt-0.5"
                            />
                            <span>{point}</span>
                          </div>
                        ))}
                        {engine.weaknesses[0] && (
                          <div className="flex items-start gap-1.5 text-[var(--fg-dim)]">
                            <AlertTriangle
                              size={11}
                              className="text-amber-400 shrink-0 mt-0.5"
                            />
                            <span>{engine.weaknesses[0]}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 2: WYKRESY I MACIERZ ZADAŃ (RADAR, SCATTER & HEATMAP MATRIX)
      =================================================================== */}
      {activeSubTab === 'charts' && (
        <div className="flex flex-col gap-4">
          {/* Mode & Filter Bar */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="matrix-mode-ocr"
                onClick={() => {
                  setMatrixMode('ocr');
                  setCategoryFilter('all');
                  setSortColumn('overallScore');
                }}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  matrixMode === 'ocr'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <Eye size={14} />
                <span>Silniki OCR ({OCR_ENGINE_BENCHMARKS.length})</span>
              </button>

              <button
                type="button"
                data-testid="matrix-mode-translator"
                onClick={() => {
                  setMatrixMode('translator');
                  setCategoryFilter('all');
                  setSortColumn('overallScore');
                }}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  matrixMode === 'translator'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                <Globe size={14} />
                <span>
                  Silniki Tłumaczy ({TRANSLATOR_ENGINE_BENCHMARKS.length})
                </span>
              </button>
            </div>

            {/* Category filter & search */}
            <div className="flex flex-wrap items-center gap-2">
              {['all', 'offline', 'web_free', 'llm', 'api_key'].map((cat) => {
                if (matrixMode === 'ocr' && cat === 'llm') return null;
                const label =
                  cat === 'all'
                    ? 'Wszystkie'
                    : cat === 'offline'
                      ? '100% Offline'
                      : cat === 'web_free'
                        ? 'Darmowe Web'
                        : cat === 'llm'
                          ? 'Modele AI / LLM'
                          : 'Klucz API';
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                      categoryFilter === cat
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-bold'
                        : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}

              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Szukaj silnika..."
                  aria-label="Szukaj silnika w tabeli benchmarków"
                  className="pl-7 pr-3 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11.5px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)] w-44"
                />
              </div>
            </div>
          </div>

          {/* Charts Row: Multi-Engine Radar Chart + Pareto Latency vs Quality Scatter Plot */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Radar size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Wykres Radarowy (Porównanie Wielowymiarowe)
                  </h3>
                </div>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Kliknij wiersz w tabeli, aby dodać/usunąć (max 4)
                </span>
              </div>

              <EngineRadarChart axes={radarAxes} series={radarSeries} />
            </div>

            <div className="lg:col-span-7 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Granica Pareto: Jakość Ogólna vs Czas Odpowiedzi (P50 ms)
                  </h3>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-[var(--fg-dim)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    Offline
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    Web Free
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-purple-400" />
                    AI/LLM
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    API Key
                  </span>
                </div>
              </div>

              <LatencyQualityScatterChart
                points={scatterPoints}
                onSelectPoint={(id) =>
                  matrixMode === 'ocr'
                    ? toggleComparedOcr(id)
                    : toggleComparedTranslator(id)
                }
              />
            </div>
          </div>

          {/* Heatmap Matrix Table */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3 overflow-x-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                {matrixMode === 'ocr'
                  ? 'Macierz Zadań OCR: Precyzja Tekstu, Ramek (IoU), Brak Przebijania (Ghosting) i Układ'
                  : 'Macierz Zadań Translatorów: Kontekst, Terminologia, Zwięzłość HUD, Tagi ASS i Języki'}
              </h3>
              <span className="text-[11px] text-[var(--fg-dim)]">
                Kliknij nagłówek kolumny, aby posortować
              </span>
            </div>

            {matrixMode === 'ocr' ? (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                    <th className="py-2 px-2">Silnik OCR</th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('overallScore')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Ogółem <ArrowUpDown size={11} />
                      </span>
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('textAccuracy')}
                    >
                      Tekst (100-CER)
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('boundsIoU')}
                    >
                      Ramki (IoU)
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('ghostingFree')}
                    >
                      Brak Przebijania
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('layoutFit')}
                    >
                      Układ & Kolumny
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('cjkSupport')}
                    >
                      Manga / CJK
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('stylizedShadowText')}
                    >
                      Cienie 3D
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('avgLatencyMs')}
                    >
                      Czas P50
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                  {filteredOcrList.map((e) => {
                    const isCompared = comparedOcrIds.includes(e.id);
                    return (
                      <tr
                        key={e.id}
                        onClick={() => toggleComparedOcr(e.id)}
                        className={`cursor-pointer transition-colors ${
                          isCompared
                            ? 'bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15'
                            : 'hover:bg-[var(--panel-hover)]'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isCompared}
                              onChange={() => {}}
                              aria-label={`Porównaj ${e.name} na wykresie radarowym`}
                              className="accent-[var(--accent)] cursor-pointer"
                            />
                            <EngineIcon id={e.id} size={16} />
                            <div className="flex flex-col">
                              <span className="font-bold text-[var(--fg-heading)]">
                                {e.name}
                              </span>
                              <span className="text-[10px] text-[var(--fg-dim)]">
                                {e.badge}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono font-bold text-[11.5px] border ${getScoreCellColor(
                              e.overallScore
                            )}`}
                          >
                            {e.overallScore}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.textAccuracy
                            )}`}
                          >
                            {e.scores.textAccuracy}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.boundsIoU
                            )}`}
                          >
                            {e.scores.boundsIoU}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.ghostingFree
                            )}`}
                          >
                            {e.scores.ghostingFree}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.layoutFit
                            )}`}
                          >
                            {e.scores.layoutFit}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.cjkSupport
                            )}`}
                          >
                            {e.scores.cjkSupport}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.stylizedShadowText
                            )}`}
                          >
                            {e.scores.stylizedShadowText}%
                          </span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px] text-[var(--fg)]">
                          {e.avgLatencyMs} ms
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                    <th className="py-2 px-2">Silnik Tłumacza</th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('overallScore')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Ogółem <ArrowUpDown size={11} />
                      </span>
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('contextualQuality')}
                    >
                      Kontekst & Styl
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('domainTerminology')}
                    >
                      Terminologia
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('hudLengthFit')}
                    >
                      Zwięzłość HUD
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('formattingPreservation')}
                    >
                      Tagi ASS/SRT
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('asianLanguages')}
                    >
                      JA / ZH / KO
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('europeanSlavicLanguages')}
                    >
                      EU / Słowiańskie
                    </th>
                    <th
                      className="py-2 px-2 cursor-pointer hover:text-[var(--fg)]"
                      onClick={() => handleSort('avgLatencyMs')}
                    >
                      Czas P50
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                  {filteredTranslatorList.map((e) => {
                    const isCompared = comparedTranslatorIds.includes(e.id);
                    return (
                      <tr
                        key={e.id}
                        onClick={() => toggleComparedTranslator(e.id)}
                        className={`cursor-pointer transition-colors ${
                          isCompared
                            ? 'bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15'
                            : 'hover:bg-[var(--panel-hover)]'
                        }`}
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isCompared}
                              onChange={() => {}}
                              aria-label={`Porównaj ${e.name} na wykresie radarowym`}
                              className="accent-[var(--accent)] cursor-pointer"
                            />
                            <EngineIcon id={e.id} size={16} />
                            <div className="flex flex-col">
                              <span className="font-bold text-[var(--fg-heading)]">
                                {e.name}
                              </span>
                              <span className="text-[10px] text-[var(--fg-dim)]">
                                {e.specialization}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono font-bold text-[11.5px] border ${getScoreCellColor(
                              e.overallScore
                            )}`}
                          >
                            {e.overallScore}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.contextualQuality
                            )}`}
                          >
                            {e.scores.contextualQuality}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.domainTerminology
                            )}`}
                          >
                            {e.scores.domainTerminology}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.hudLengthFit
                            )}`}
                          >
                            {e.scores.hudLengthFit}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.formattingPreservation
                            )}`}
                          >
                            {e.scores.formattingPreservation}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.asianLanguages
                            )}`}
                          >
                            {e.scores.asianLanguages}%
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[11px] border ${getScoreCellColor(
                              e.scores.europeanSlavicLanguages
                            )}`}
                          >
                            {e.scores.europeanSlavicLanguages}%
                          </span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px] text-[var(--fg)]">
                          {e.avgLatencyMs} ms
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 3: INSPEKTOR NAKŁADANIA I PRZEBIJANIA (VISUAL OVERLAY LAB)
      =================================================================== */}
      {activeSubTab === 'inspector' && (
        <div className="flex flex-col gap-4">
          {/* Controls Bar: Scene Selector + OCR Engine + Translator Engine + Layer Mode */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-scene-select"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase"
              >
                1. Scena i Układ Testowy:
              </label>
              <select
                id="inspector-scene-select"
                data-testid="inspector-scene-select"
                value={selectedSceneId}
                onChange={(e) => {
                  setSelectedSceneId(e.target.value);
                  setSelectedBlockId(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
              >
                {VISUAL_BENCHMARK_SCENES.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-ocr-select"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase"
              >
                2. Silnik OCR (Geometria Ramek i Inpainting):
              </label>
              <select
                id="inspector-ocr-select"
                data-testid="inspector-ocr-select"
                value={inspectorOcrId}
                onChange={(e) => setInspectorOcrId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
              >
                {OCR_ENGINE_BENCHMARKS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} (IoU: {o.scores.boundsIoU}%)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-translator-select"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase"
              >
                3. Silnik Tłumacza (Długość i Dopasowanie):
              </label>
              <select
                id="inspector-translator-select"
                data-testid="inspector-translator-select"
                value={inspectorTranslatorId}
                onChange={(e) => setInspectorTranslatorId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold focus:outline-none focus:border-[var(--accent)]"
              >
                {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name} (HUD Fit: {tr.scores.hudLengthFit}%)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="inspector-font-offset"
                className="text-[11px] font-bold text-[var(--fg-dim)] uppercase flex items-center justify-between"
              >
                <span>4. Korekta Czcionki HUD:</span>
                <span className="font-mono text-[var(--accent)]">
                  {fontSizeOffset >= 0 ? `+${fontSizeOffset}px` : `${fontSizeOffset}px`}
                </span>
              </label>
              <input
                id="inspector-font-offset"
                type="range"
                min={-4}
                max={4}
                step={1}
                value={fontSizeOffset}
                onChange={(e) => setFontSizeOffset(Number(e.target.value))}
                className="accent-[var(--accent)] mt-1.5 cursor-pointer"
              />
            </div>
          </div>

          {/* 4 Live KPI Metric Cards for Selected Scene & Engine Pair */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Widoczność Oryginału (Ghosting)
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-ghosting-pct"
                  className={`text-[20px] font-mono font-bold ${
                    inspectorEvaluation.avgGhostingBleedPct <= 3
                      ? 'text-emerald-400'
                      : inspectorEvaluation.avgGhostingBleedPct <= 9
                        ? 'text-amber-400'
                        : 'text-red-400'
                  }`}
                >
                  {inspectorEvaluation.avgGhostingBleedPct}%
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  0% = pełne zakrycie
                </span>
              </div>
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Dokładność Ramek OCR (IoU)
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-bbox-iou"
                  className="text-[20px] font-mono font-bold text-sky-400"
                >
                  {inspectorEvaluation.avgBboxIoUPct}%
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  Błąd znaków CER: {inspectorEvaluation.avgCerPct}%
                </span>
              </div>
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Dopasowanie Typografii (Layout Fit)
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-typography-score"
                  className="text-[20px] font-mono font-bold text-[var(--accent)]"
                >
                  {inspectorEvaluation.avgTypographyScore}/100
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  Kolizje bloków: {inspectorEvaluation.collisionCount}
                </span>
              </div>
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-1">
              <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                Ocena Wizualna In-Place
              </span>
              <div className="flex items-baseline justify-between">
                <span
                  data-testid="metric-overall-visual"
                  className="text-[20px] font-mono font-bold text-emerald-400"
                >
                  {inspectorEvaluation.overallVisualScore} pkt
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  ~{inspectorEvaluation.estimatedTotalLatencyMs} ms łącznie
                </span>
              </div>
            </div>
          </div>

          {/* Canvas + Block Telemetry Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              {/* Layer Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {
                        id: 'final_overlay',
                        label: '1. Wynik Nakładki In-Place',
                      },
                      {
                        id: 'ghosting_heatmap',
                        label: '2. Mapa Przebijania Oryginału (Ghosting)',
                      },
                      {
                        id: 'bounds_geometry',
                        label: '3. Geometria Ramek (Tight / Safe / Render)',
                      },
                      {
                        id: 'original_source',
                        label: '4. Oryginalny Ekran Źródłowy',
                      },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`layer-mode-${m.id}`}
                      onClick={() => setLayerMode(m.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        layerMode === m.id
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--control-bg)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <OverlayInspectorCanvas
                scene={selectedScene}
                evaluation={inspectorEvaluation}
                layerMode={layerMode}
                selectedBlockId={activeBlockEval?.blockId ?? null}
                onSelectBlock={setSelectedBlockId}
              />

              <p className="text-[11.5px] text-[var(--fg-dim)] leading-relaxed">
                <strong className="text-[var(--fg-heading)]">
                  Opis zadania:{' '}
                </strong>
                {selectedScene.description}
              </p>
            </div>

            {/* Right Column: Block-by-block metrics from solveBlockLayout */}
            <div className="lg:col-span-4 bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                <div className="flex items-center gap-1.5">
                  <Sliders size={15} className="text-[var(--accent)]" />
                  <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                    Parametry Bloku (solveBlockLayout)
                  </h3>
                </div>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Kliknij blok na ekranie
                </span>
              </div>

              <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
                {inspectorEvaluation.blocks.map((blk) => {
                  const isSel = activeBlockEval?.blockId === blk.blockId;
                  return (
                    <button
                      key={blk.blockId}
                      type="button"
                      onClick={() => setSelectedBlockId(blk.blockId)}
                      className={`p-2.5 rounded-xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer ${
                        isSel
                          ? 'bg-[var(--accent)]/12 border-[var(--accent)]'
                          : 'bg-[var(--control-bg)]/50 border-[var(--border)] hover:bg-[var(--panel-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-mono font-bold text-[var(--accent)] uppercase">
                          {blk.solvedLayout.alignment.toUpperCase()} • Czcionka{' '}
                          {blk.solvedLayout.fontSizePx}px (Stretch{' '}
                          {blk.solvedLayout.fontStretchPct}%)
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            blk.ghostingBleedPct <= 2.5
                              ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                              : 'bg-red-500/20 text-red-400 border-red-500/30'
                          }`}
                        >
                          Ghosting: {blk.ghostingBleedPct}%
                        </span>
                      </div>

                      <div className="text-[11px] text-[var(--fg-dim)] truncate">
                        Oryginał: &ldquo;{blk.sourceText}&rdquo;
                      </div>
                      <div className="text-[11.5px] font-bold text-[var(--fg-heading)] leading-snug">
                        Tłumaczenie: &ldquo;{blk.translatedText}&rdquo;
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[var(--border)]/60 text-[10px] font-mono text-[var(--fg-dim)]">
                        <span>IoU: {blk.bboxIoUPct}%</span>
                        <span>Skala: {blk.fontScaleRetentionPct}%</span>
                        <span>TopTrim: -{blk.topTrimOffsetPx}px</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 4: TESTER NA ŻYWO I KORPUS DANYCH (LIVE RUNNER & CORPUS)
      =================================================================== */}
      {activeSubTab === 'runner' && (
        <div className="flex flex-col gap-4">
          {/* Live Runner Control Card */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={17} className="text-emerald-400" />
                <h2 className="text-[14px] font-bold text-[var(--fg-heading)]">
                  Lokalny Benchmark Pipeline&apos;u Visiglot (Layout Solver +
                  Inpainting + Translatory)
                </h2>
              </div>
              <p className="text-[12px] text-[var(--fg-dim)]">
                Przepuszcza wszystkie {VISUAL_BENCHMARK_SCENES.length} scen
                wizualnych przez algorytm{' '}
                <code className="font-mono text-[var(--fg)]">
                  solveBlockLayout
                </code>
                , oblicza wskaźniki przebijania tekstu (Ghosting), mierzy czas
                wykonania na Twoim procesorze oraz testuje aktywny tłumacz.
              </p>
            </div>

            <button
              type="button"
              data-testid="run-live-benchmark-btn"
              disabled={isRunningLive}
              onClick={handleRunLiveBenchmark}
              className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-bold text-[12.5px] flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-xs"
            >
              <Play size={15} />
              <span>
                {isRunningLive
                  ? 'Wykonywanie testów...'
                  : 'Uruchom Benchmark na tym PC'}
              </span>
            </button>
          </div>

          {liveSummary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Przetestowane Kombinacje Scen
                </span>
                <span
                  data-testid="live-scenes-count"
                  className="text-[19px] font-mono font-bold text-[var(--fg-heading)]"
                >
                  {liveSummary.totalScenesEvaluated} scen
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Ostatni pomiar: {liveSummary.timestamp}
                </span>
              </div>

              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Średni Czas solveBlockLayout
                </span>
                <span className="text-[19px] font-mono font-bold text-emerald-400">
                  {liveSummary.layoutSolverAvgMs} ms / blok
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Całkowity czas: {liveSummary.totalDurationMs} ms
                </span>
              </div>

              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Próbki Korpusu Translacji
                </span>
                <span className="text-[19px] font-mono font-bold text-sky-400">
                  {liveSummary.totalCorpusSamplesEvaluated} przekładów
                </span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Metryki: chrF++ • Glosariusz • HUD Fit
                </span>
              </div>

              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-0.5">
                <span className="text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  Test Aktywnego Tłumacza
                </span>
                <span className="text-[19px] font-mono font-bold text-[var(--accent)]">
                  {liveSummary.liveTranslatorTested
                    ? `${liveSummary.liveTranslatorTested.score} pkt (${liveSummary.liveTranslatorTested.latencyMs} ms)`
                    : `${settings.translation.active_provider || 'GoogleFree'} Gotowy`}
                </span>
                <span className="text-[10px] text-[var(--fg-dim)] truncate">
                  {liveSummary.liveTranslatorTested
                    ? `Wynik: "${liveSummary.liveTranslatorTested.sampleOutput}"`
                    : 'Kliknij „Uruchom Benchmark”, aby zmierzyć ping'}
                </span>
              </div>
            </div>
          )}

          {/* Multi-Domain Corpus Explorer */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
              <div>
                <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
                  Eksplorator Korpusu Zadań Translacyjnych (chrF++, Słownictwo Domenowe i Zwięzłość HUD)
                </h3>
                <p className="text-[11px] text-[var(--fg-dim)]">
                  Porównaj, jak poszczególne silniki tłumaczą to samo zdanie i jak ich długość wpływa na nakładkę ekranową
                </p>
              </div>

              <select
                data-testid="corpus-sample-select"
                aria-label="Wybierz próbkę z korpusu tłumaczeń"
                value={selectedCorpusSampleId}
                onChange={(e) => setSelectedCorpusSampleId(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold"
              >
                {TRANSLATION_BENCHMARK_CORPUS.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.domainLabel}] {s.sourceText.slice(0, 48)}
                  </option>
                ))}
              </select>
            </div>

            {/* Source & Reference Box */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-mono font-bold uppercase text-[var(--fg-dim)]">
                  Tekst Źródłowy ({selectedCorpusSample.sourceLang.toUpperCase()})
                </span>
                <p className="text-[13px] font-bold text-[var(--fg-heading)] select-text">
                  {selectedCorpusSample.sourceText}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-mono font-bold uppercase text-emerald-400">
                  Wzorcowe Tłumaczenie Referencyjne (Ground Truth)
                </span>
                <p className="text-[13px] font-bold text-emerald-400 select-text">
                  {selectedCorpusSample.referenceTranslation}
                </p>
              </div>
            </div>

            {/* Engine Outputs Comparison Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                    <th className="py-2 px-2">Silnik</th>
                    <th className="py-2 px-2">Przetłumaczony Tekst</th>
                    <th className="py-2 px-2">Wynik Łączny</th>
                    <th className="py-2 px-2">chrF++</th>
                    <th className="py-2 px-2">Terminologia</th>
                    <th className="py-2 px-2">Stosunek Długości (HUD Fit)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                  {corpusSampleEvaluations.map((ev) => (
                    <tr key={ev.engineId} className="hover:bg-[var(--panel-hover)]">
                      <td className="py-2.5 px-2 font-bold text-[var(--fg-heading)]">
                        <div className="flex items-center gap-2">
                          <EngineIcon id={ev.engineId} size={15} />
                          <span>{ev.engineId}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 select-text text-[var(--fg)]">
                        {ev.outputText}
                      </td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${getScoreCellColor(
                            ev.compositeScore
                          )}`}
                        >
                          {ev.compositeScore} pkt
                        </span>
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.chrfScore}%
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.termHitRatePct}%
                      </td>
                      <td className="py-2.5 px-2 font-mono text-[11px]">
                        {ev.lengthRatio}x ({ev.hudFitScore}% Fit)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
