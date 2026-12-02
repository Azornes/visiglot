import type { DynamicExtensionInfo } from '../../types/index.ts';
import { detectStubOrEchoTranslation } from '../benchmarkMetrics.ts';
import { BUNDLED_DYNAMIC_TRANSLATORS_META } from '../bundledDynamicMeta.ts';
import {
  computeSplitTranslatorScores,
  DICTIONARY_BENCHMARK_SAMPLES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  classifyExecutionProvenance,
  analyzeTranslatorCloneOverlap,
} from '../benchmarkCredibility.ts';
import {
  computeTailLatencyStability,
  buildTranslatorScoreAttribution,
} from '../benchmarkInsights.ts';
import { evaluateTranslationSample } from '../benchmarkScoring.ts';
import type {
  BenchmarkUseCaseId,
  RawMeasuredTranslatorEngine,
  TranslatorEngineBenchmarkProfile,
  TranslationBenchmarkSample,
  TranslationSampleEvaluation,
  UserMeasuredBenchmarksStore,
} from './benchmarkTypes.ts';
import {
  TRANSLATOR_ENGINE_STATIC_META,
  type TranslatorEngineStaticMeta,
} from './engineStaticMeta.ts';
import {
  mergeEngineCatalogMeta,
  resolveMeasuredLatencyStats,
  resolveUntestedEngineMeta,
} from './profileBuilderShared.ts';

function deriveDynamicTranslatorCategory(
  ext: DynamicExtensionInfo
): { category: TranslatorEngineBenchmarkProfile['category']; hasSecret: boolean } {
  const hasSecret = Boolean(
    ext.configSchema?.some(
      (f) => f.type === 'secret' || f.id.toLowerCase().includes('key') || f.id.toLowerCase().includes('token')
    )
  );
  const category: TranslatorEngineBenchmarkProfile['category'] =
    ext.executionType === 'llm'
      ? 'llm'
      : ext.executionType === 'api' || hasSecret
        ? 'api_key'
        : 'web_free';
  return { category, hasSecret };
}

export function buildTranslatorProfilesFromStore(
  store: UserMeasuredBenchmarksStore,
  corpus: TranslationBenchmarkSample[],
  registeredDynamicTranslators: readonly DynamicExtensionInfo[],
  userTranslators: Record<string, RawMeasuredTranslatorEngine>
): TranslatorEngineBenchmarkProfile[] {
  const sampleByRawKey = new Map<string, TranslationBenchmarkSample>();
  for (const smp of corpus) {
    sampleByRawKey.set(smp.rawSampleKey, smp);
    sampleByRawKey.set(smp.id, smp);
  }

  const combinedMeta = mergeEngineCatalogMeta<TranslatorEngineStaticMeta>({
    staticMeta: TRANSLATOR_ENGINE_STATIC_META,
    bundledDynamicMeta: BUNDLED_DYNAMIC_TRANSLATORS_META,
    registeredDynamic: registeredDynamicTranslators,
    userMeasured: userTranslators,
    skipUserId: (key) => key === 'qcri',
    onMergeDynamic: (existing, ext) => {
      if (ext.specialization) existing.specialization = ext.specialization;
      const { category, hasSecret } = deriveDynamicTranslatorCategory(ext);
      if (ext.executionType === 'llm' || ext.executionType === 'api' || hasSecret) {
        existing.category = category;
      }
    },
    createFromDynamic: (ext) => {
      const { category } = deriveDynamicTranslatorCategory(ext);
      return {
        id: ext.id,
        name: ext.name || ext.id,
        category,
        badge: `JS v${ext.version || '1.0'}`,
        specialization: ext.specialization || 'Dynamiczna wtyczka QuickJS',
        defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
        bestFor: ext.bestFor || ['Tłumaczenie tekstu'],
        weaknesses: ext.weaknesses || ['Wymaga przetestowania na PC'],
      };
    },
    createFromUserMeasured: (id, name) => ({
      id,
      name,
      category: 'web_free',
      badge: 'MODUŁ',
      specialization: 'Zewnętrzna lub zapisana wtyczka tłumacza',
      defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
      bestFor: ['Tłumaczenie tekstu'],
      weaknesses: ['Wymaga przetestowania na PC'],
    }),
  });

  const cloneAnalysisInputs: Array<{
    id: string;
    tested: boolean;
    samples: Record<string, string>;
  }> = [];
  for (const meta of combinedMeta) {
    const raw = store.translators[meta.id];
    let isTested = Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs);
    const sampleMap: Record<string, string> = {};
    if (isTested && raw?.samples) {
      for (const smp of corpus) {
        const rawSmp = raw.samples[smp.rawSampleKey] ?? raw.samples[smp.id];
        if (rawSmp?.success && rawSmp.translatedText?.trim()) {
          const stub = detectStubOrEchoTranslation(
            rawSmp.translatedText,
            smp.sourceText,
            smp.sourceLang,
            smp.targetLang
          );
          if (!stub.isStubOrEcho) {
            sampleMap[smp.rawSampleKey] = rawSmp.translatedText.trim();
          }
        }
      }
      if (Object.keys(sampleMap).length === 0) {
        isTested = false;
      }
    }
    cloneAnalysisInputs.push({
      id: meta.id,
      tested: isTested,
      samples: sampleMap,
    });
  }
  const cloneOverlapMap = analyzeTranslatorCloneOverlap(cloneAnalysisInputs);

  return combinedMeta.map((meta) => {
    const raw = store.translators[meta.id];
    let isTested = Boolean(raw && raw.tested && raw.successCount > 0 && raw.avgLatencyMs);
    if (isTested && raw?.samples) {
      const nonStubCount = Object.values(raw.samples).filter((s) => {
        if (!s?.success || !s.translatedText?.trim()) return false;
        return !detectStubOrEchoTranslation(s.translatedText, '').isStubOrEcho;
      }).length;
      if (nonStubCount === 0) {
        isTested = false;
      }
    }
    const contrastiveRun = store.contrastiveRuns?.[meta.id];
    const contrastiveScore = contrastiveRun ? contrastiveRun.scorePct : null;
    const contrastiveTestedPairs = contrastiveRun ? contrastiveRun.passedPairs : 0;

    if (!isTested || !raw) {
      const untested = resolveUntestedEngineMeta(raw, meta.defaultPendingReason);
      const cleanLat = raw?.warmP50Ms ?? 0;
      return {
        id: meta.id,
        name: meta.name,
        category: meta.category,
        role: meta.role ?? 'translator',
        badge: meta.badge,
        specialization: meta.specialization,
        tested: false,
        failedOnUserPc: untested.testedOnUserPc,
        testedAt: untested.testedAt,
        testedInEnvironment: untested.testedInEnvironment,
        provenanceKind: untested.provenanceKind,
        provenanceLabel: untested.provenanceLabel,
        isSimulated: false,
        testedSamplesCount: 0,
        totalSamplesCount: corpus.length,
        datasetVersion: untested.datasetVersion,
        burstStressReport: store.burstReports?.[meta.id] ?? raw?.burstStressReport ?? null,
        pendingReason: untested.pendingReason,
        errorCategory: untested.errorCategory,
        errorClassification: untested.errorClassification,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        p99LatencyMs: 0,
        warmP50Ms: cleanLat,
        warmP95Ms: 0,
        coldStartMs: null,
        hasColdStartOutlier: false,
        avgLengthExpansionRatio: 0,
        overallScore: 0,
        supportedQualityScore: 0,
        crossLangScore: null,
        crossLangTestedCount: 0,
        dictionaryScore: null,
        dictionaryTestedCount: 0,
        contrastiveScore,
        contrastiveTestedPairs,
        cloneOfEngineId: null,
        cloneOverlapPct: 0,
        tailLatencyRatio: 1,
        isTailUnstable: false,
        tailSeverityLabel: 'Stabilny (1×)',
        scoreAttribution: null,
        scores: {
          contextualQuality: 0,
          domainTerminology: 0,
          hudLengthFit: 0,
          formattingPreservation: 0,
          asianLanguages: 0,
          europeanSlavicLanguages: 0,
          speedScore: 0,
          reliabilityScore: 0,
        },
        useCaseScores: {
          inplace_game_hud: 0,
          manga_ja: 0,
          manhua_zh: 0,
          manhwa_ko: 0,
          dark_ui_buttons: 0,
          ghosting_3d_shadows: 0,
          subtitles_srt_ass: 0,
          rpg_items_tech: 0,
          offline_privacy: 0,
          nordic_arabic_slavic: 0,
        },
        bestFor: meta.bestFor,
        weaknesses: meta.weaknesses,
      };
    }

    const evalsByDomain = new Map<BenchmarkUseCaseId, TranslationSampleEvaluation[]>();
    const allEvals: TranslationSampleEvaluation[] = [];
    const sampleDurations: number[] = [];

    for (const smp of corpus) {
      const rawSmp = raw.samples?.[smp.rawSampleKey] ?? raw.samples?.[smp.id];
      if (rawSmp && rawSmp.success && rawSmp.translatedText.trim().length > 0) {
        if (rawSmp.durationMs > 0) sampleDurations.push(rawSmp.durationMs);
        const ev = evaluateTranslationSample(rawSmp.translatedText, smp, meta.id);
        const list = evalsByDomain.get(smp.domain) ?? [];
        list.push(ev);
        evalsByDomain.set(smp.domain, list);
        allEvals.push(ev);
      }
    }

    const totalSamples = corpus.length;
    const testedCount = allEvals.length;
    const reliabilityScore = Math.round((testedCount / Math.max(1, totalSamples)) * 100);
    const {
      latBreakdown,
      avgLatencyMs,
      warmP50Ms,
      warmP95Ms,
      p95LatencyMs,
      p99LatencyMs,
      speedScore,
    } = resolveMeasuredLatencyStats({
      durations: sampleDurations,
      raw,
      fallbackAvgMs: 500,
      fallbackWarmP95Multiplier: 1.3,
    });

    const avgOf = (items: TranslationSampleEvaluation[], pick: (e: TranslationSampleEvaluation) => number): number => {
      if (items.length === 0) return 0;
      return Math.round(items.reduce((acc, it) => acc + pick(it), 0) / items.length);
    };

    const contextualQuality = avgOf(allEvals, (e) => e.chrfScore);
    const domainTerminology = avgOf(allEvals, (e) => e.termHitRatePct);
    const hudLengthFit = avgOf(allEvals, (e) => e.hudFitScore);
    const formattingPreservation = avgOf(allEvals, (e) => e.tagPreservationPct);

    const asianEvals = (['manga_ja', 'manhua_zh', 'manhwa_ko'] as BenchmarkUseCaseId[]).flatMap(
      (d) => evalsByDomain.get(d) ?? []
    );
    const asianLanguages = asianEvals.length > 0 ? avgOf(asianEvals, (e) => e.compositeScore) : 0;

    const euroEvals = (
      [
        'inplace_game_hud',
        'dark_ui_buttons',
        'rpg_items_tech',
        'subtitles_srt_ass',
        'nordic_arabic_slavic',
      ] as BenchmarkUseCaseId[]
    ).flatMap((d) => evalsByDomain.get(d) ?? []);
    const europeanSlavicLanguages = euroEvals.length > 0 ? avgOf(euroEvals, (e) => e.compositeScore) : 0;

    const avgLengthExpansionRatio =
      allEvals.length > 0
        ? Number((allEvals.reduce((s, e) => s + e.lengthRatio, 0) / allEvals.length).toFixed(2))
        : 1.0;

    const domainScoreOrZero = (d: BenchmarkUseCaseId): number => {
      const evs = evalsByDomain.get(d);
      if (!evs || evs.length === 0) return 0;
      return avgOf(evs, (e) => e.compositeScore);
    };

    const hudScore = domainScoreOrZero('inplace_game_hud');
    const darkUiScore = domainScoreOrZero('dark_ui_buttons');

    const useCaseScores: Record<BenchmarkUseCaseId, number> = {
      inplace_game_hud: hudScore > 0 ? Math.round(hudScore * 0.75 + speedScore * 0.25) : 0,
      manga_ja: domainScoreOrZero('manga_ja'),
      manhua_zh: domainScoreOrZero('manhua_zh'),
      manhwa_ko: domainScoreOrZero('manhwa_ko'),
      dark_ui_buttons: darkUiScore,
      ghosting_3d_shadows: hudScore > 0 ? Math.round(hudScore * 0.6 + hudLengthFit * 0.4) : darkUiScore,
      subtitles_srt_ass: domainScoreOrZero('subtitles_srt_ass'),
      rpg_items_tech: domainScoreOrZero('rpg_items_tech'),
      offline_privacy: meta.category === 'offline' ? reliabilityScore : 0,
      nordic_arabic_slavic: domainScoreOrZero('nordic_arabic_slavic'),
    };

    const avgSampleComposite =
      allEvals.length > 0
        ? allEvals.reduce((s, e) => s + e.compositeScore, 0) / allEvals.length
        : 0;
    const coverageRatio = testedCount / Math.max(1, totalSamples);
    const overallScore = Number(
      (
        avgSampleComposite * (0.55 + 0.25 * coverageRatio) +
        speedScore * 0.10 +
        reliabilityScore * 0.10
      ).toFixed(1)
    );

    const splitScores = computeSplitTranslatorScores({
      compositeScores: allEvals.map((e) => e.compositeScore),
      testedCount,
      totalCount: totalSamples,
    });

    const crossLangEvals: TranslationSampleEvaluation[] = [];
    for (const smp of CROSS_LANG_TRANSLATION_SAMPLES) {
      const rawSmp = raw.samples?.[smp.rawSampleKey] ?? raw.samples?.[smp.id];
      if (rawSmp && rawSmp.success && rawSmp.translatedText.trim().length > 0) {
        crossLangEvals.push(evaluateTranslationSample(rawSmp.translatedText, smp, meta.id));
      }
    }
    const crossLangScore =
      crossLangEvals.length > 0 ? avgOf(crossLangEvals, (e) => e.compositeScore) : null;

    const dictEvals: TranslationSampleEvaluation[] = [];
    for (const smp of DICTIONARY_BENCHMARK_SAMPLES) {
      const rawSmp = raw.samples?.[smp.rawSampleKey] ?? raw.samples?.[smp.id];
      if (rawSmp && rawSmp.success && rawSmp.translatedText.trim().length > 0) {
        dictEvals.push(evaluateTranslationSample(rawSmp.translatedText, smp, meta.id));
      }
    }
    const dictionaryScore =
      dictEvals.length > 0 ? avgOf(dictEvals, (e) => e.compositeScore) : null;

    const envStr = raw.testedInEnvironment ?? 'linux_node_live';
    const provenance = classifyExecutionProvenance(envStr, true);
    const cloneInfo = cloneOverlapMap[meta.id];
    const weaknesses = [...meta.weaknesses];
    if (cloneInfo) {
      weaknesses.unshift(
        `Podejrzenie klonu/aliasu: ${cloneInfo.overlapPct}% identycznych wyników jak ${cloneInfo.cloneOfEngineId}`
      );
    }
    if (provenance.isSimulated) {
      weaknesses.unshift(
        'Pomiar pochodzi z symulacji przeglądarkowej (Mock Polyfill) — wykluczony z rankingu natywnego'
      );
    }

    const tailStats = computeTailLatencyStability(warmP50Ms || avgLatencyMs, p95LatencyMs);
    const scoreAttribution = buildTranslatorScoreAttribution({
      overallScore,
      supportedQualityScore: splitScores.supportedQualityScore,
      avgSampleComposite,
      testedCount,
      totalCount: totalSamples,
      speedScore,
      warmP50Ms: warmP50Ms || avgLatencyMs,
      p95LatencyMs,
      reliabilityScore,
      cloneOfEngineId: cloneInfo?.cloneOfEngineId ?? null,
      cloneOverlapPct: cloneInfo?.overlapPct ?? 0,
    });

    return {
      id: meta.id,
      name: meta.name,
      category: meta.category,
      role: meta.role ?? 'translator',
      badge: meta.badge,
      specialization: meta.specialization,
      tested: true,
      failedOnUserPc: false,
      testedAt: raw.testedAt ?? null,
      testedInEnvironment: envStr,
      provenanceKind: provenance.kind,
      provenanceLabel: provenance.label,
      isSimulated: provenance.isSimulated,
      testedSamplesCount: testedCount,
      totalSamplesCount: totalSamples,
      datasetVersion: raw.datasetVersion ?? null,
      burstStressReport: store.burstReports?.[meta.id] ?? raw?.burstStressReport ?? null,
      pendingReason: null,
      avgLatencyMs,
      p95LatencyMs,
      p99LatencyMs,
      warmP50Ms,
      warmP95Ms,
      coldStartMs: latBreakdown.coldStartMs,
      hasColdStartOutlier: latBreakdown.hasColdStartOutlier,
      avgLengthExpansionRatio,
      overallScore,
      supportedQualityScore: splitScores.supportedQualityScore,
      crossLangScore,
      crossLangTestedCount: crossLangEvals.length,
      dictionaryScore,
      dictionaryTestedCount: dictEvals.length,
      contrastiveScore,
      contrastiveTestedPairs,
      cloneOfEngineId: cloneInfo?.cloneOfEngineId ?? null,
      cloneOverlapPct: cloneInfo?.overlapPct ?? 0,
      tailLatencyRatio: tailStats.tailRatio,
      isTailUnstable: tailStats.isTailUnstable,
      tailSeverityLabel: tailStats.label,
      scoreAttribution,
      scores: {
        contextualQuality,
        domainTerminology,
        hudLengthFit,
        formattingPreservation,
        asianLanguages,
        europeanSlavicLanguages,
        speedScore,
        reliabilityScore,
      },
      useCaseScores,
      bestFor: meta.bestFor,
      weaknesses,
    };
  });
}
