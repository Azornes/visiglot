import React from 'react';
import { BookOpen, Scale } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import { EngineIcon } from '../../common/EngineIcons';
import {
  CONTRASTIVE_TRANSLATION_PAIRS,
  CROSS_LANG_TRANSLATION_SAMPLES,
  DICTIONARY_BENCHMARK_SAMPLES,
  GLOSSARY_COMPLIANCE_PACKS,
  TRANSLATION_BENCHMARK_CORPUS,
  TRANSLATOR_ENGINE_BENCHMARKS,
} from '../../../services/benchmarkEngine';
import type { LiveRunnerTabProps } from '../LiveRunnerTab';

export type CorpusLlmLabsSectionProps = Pick<
  LiveRunnerTabProps,
  | 'testingEngineId'
  | 'isBatchRunning'
  | 'onNavigateSettings'
  | 'corpusDirection'
  | 'onChangeCorpusDirection'
  | 'onRunExtendedCorpusPack'
  | 'contrastiveResult'
  | 'onRunContrastiveSuite'
  | 'corpusDomainFilter'
  | 'onChangeCorpusDomainFilter'
  | 'filteredCorpusSamples'
  | 'selectedCorpusSample'
  | 'onChangeSelectedCorpusSampleId'
  | 'corpusSampleEvaluations'
  | 'llmJudgeByKey'
  | 'evaluatingJudgeKey'
  | 'llmJudgeError'
  | 'onEvaluateLlmJudge'
  | 'selectedLabTranslatorId'
  | 'onChangeSelectedLabTranslatorId'
  | 'glossaryResult'
  | 'onRunGlossaryCompliance'
  | 'getScoreCellColor'
>;

const CORPUS_ENGINE_DISPLAY_NAMES: Record<string, string> = {
  GoogleFree: 'Google Translate',
  DeepL: 'DeepL API',
  Grok: 'Grok API',
  CustomLLM: 'Custom LLM',
  alibaba: 'Alibaba',
  baidu: 'Baidu',
  bing: 'Bing Translator',
  caiyun: 'Caiyun',
  cambridge: 'Cambridge',
  cloudtranslation: 'CloudTranslation',
  duckduckgo: 'DuckDuckGo',
  fallback: 'Fallback',
  gemini: 'Google Gemini',
  itranslate: 'iTranslate',
  lara: 'Lara',
  libretranslate: 'LibreTranslate',
  linguee: 'Linguee',
  lingva: 'Lingva',
  lingvanex: 'Lingvanex',
  modernmt: 'ModernMT',
  mymemory: 'MyMemory',
  niutrans: 'NiuTrans',
  opus_mt: 'OPUS-MT',
  papago: 'Papago',
  pons: 'PONS',
  qcri: 'QCRI',
  reverso: 'Reverso',
  sogou: 'Sogou',
  systran: 'SYSTRAN',
  tartunlp: 'TartuNLP',
  translatecom: 'Translate.com',
  transmart: 'Tencent TranSmart',
  volcengine: 'ByteDance Volcano',
  xunjie: 'Xunjie',
  yandex: 'Yandex',
  youdao: 'Youdao',
};

const CORPUS_DOMAIN_KEY_MAP: Record<string, { key: string; fallback: string }> = {
  inplace_game_hud: { key: 'benchmarks.labs.domainHud', fallback: 'Game HUD & Keybinds (3)' },
  dark_ui_buttons: { key: 'benchmarks.labs.domainDarkUi', fallback: 'Dark UI / EN+DE (3)' },
  manga_ja: { key: 'benchmarks.labs.domainMangaJa', fallback: 'Manga & VN JA (3)' },
  manhua_zh: { key: 'benchmarks.labs.domainManhuaZh', fallback: 'Manhua Xianxia ZH (3)' },
  manhwa_ko: { key: 'benchmarks.labs.domainManhwaKo', fallback: 'Manhwa System KO (3)' },
  rpg_items_tech: { key: 'benchmarks.labs.domainRpgTech', fallback: 'RPG Lore & IT Logs (3)' },
  subtitles_srt_ass: { key: 'benchmarks.labs.domainSubtitles', fallback: 'ASS Subtitles EN/FR (3)' },
  nordic_arabic_slavic: { key: 'benchmarks.labs.domainRtlSlavic', fallback: 'RU / UK / AR RTL (3)' },
};

function getCorpusEngineDisplayName(engineId: string): string {
  const mapped = CORPUS_ENGINE_DISPLAY_NAMES[engineId];
  if (mapped) return mapped;
  const bench = TRANSLATOR_ENGINE_BENCHMARKS.find((tr) => tr.id === engineId);
  return bench ? bench.name.split(' (')[0] : engineId;
}

export const CorpusLlmLabsSection: React.FC<CorpusLlmLabsSectionProps> = ({
  testingEngineId,
  isBatchRunning,
  onNavigateSettings,
  corpusDirection,
  onChangeCorpusDirection,
  onRunExtendedCorpusPack,
  contrastiveResult,
  onRunContrastiveSuite,
  corpusDomainFilter,
  onChangeCorpusDomainFilter,
  filteredCorpusSamples,
  selectedCorpusSample,
  onChangeSelectedCorpusSampleId,
  corpusSampleEvaluations,
  llmJudgeByKey,
  evaluatingJudgeKey,
  llmJudgeError,
  onEvaluateLlmJudge,
  selectedLabTranslatorId,
  onChangeSelectedLabTranslatorId,
  glossaryResult,
  onRunGlossaryCompliance,
  getScoreCellColor,
}) => {
  const { t } = useTranslation();

  return (
    <div className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div>
          <h3 className="text-[13.5px] font-bold text-[var(--fg-heading)]">
            {t('benchmarks.labs.corpusResultsTitle', {
              samples: filteredCorpusSamples.length,
              engines: corpusSampleEvaluations.length,
              defaultValue: 'Corpus Translation Results ({{samples}} samples • {{engines}} engines)',
            })}
          </h3>
          <p className="text-[11px] text-[var(--fg-dim)]">
            {t('benchmarks.labs.corpusResultsSubtitle', {
              defaultValue:
                'Authentic engine outputs: corpus → PL, Cross-Lang pairs (→ EN/DE), and headword dictionaries.',
            })}
          </p>
        </div>

        <select
          data-testid="corpus-sample-select"
          aria-label={t('benchmarks.labs.selectCorpusSampleAria', {
            defaultValue: 'Select translation corpus sample',
          })}
          value={selectedCorpusSample.id}
          onChange={(e) => onChangeSelectedCorpusSampleId(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[12px] text-[var(--fg-heading)] font-semibold max-w-full sm:max-w-[440px]"
        >
          {filteredCorpusSamples.map((s) => {
            const domainMeta = CORPUS_DOMAIN_KEY_MAP[s.domain];
            const indexMatch = s.domainLabel.match(/\(\d+\/\d+(?:\s+[A-Z]{2})?\)/);
            const localizedDomain = domainMeta
              ? `${t(domainMeta.key, { defaultValue: domainMeta.fallback }).replace(/\s*\(\d+\)\s*$/, '')}${
                  indexMatch ? ` ${indexMatch[0]}` : ''
                }`
              : s.domainLabel;
            return (
              <option key={s.id} value={s.id}>
                [{localizedDomain} • {s.sourceLang.toUpperCase()}→{s.targetLang.toUpperCase()}] {s.sourceText.slice(0, 52)}
              </option>
            );
          })}
        </select>
      </div>

      {/* Corpus Direction / Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'main', label: `→ PL (${TRANSLATION_BENCHMARK_CORPUS.length})` },
              {
                id: 'cross_lang',
                label: t('benchmarks.labs.dirCrossLang', {
                  count: CROSS_LANG_TRANSLATION_SAMPLES.length,
                  defaultValue: 'Cross-Lang → EN/DE ({{count}})',
                }),
              },
              {
                id: 'dictionary',
                label: t('benchmarks.labs.dirDictionary', {
                  count: DICTIONARY_BENCHMARK_SAMPLES.length,
                  defaultValue: 'Dictionaries ({{count}})',
                }),
              },
              {
                id: 'contrastive',
                label: t('benchmarks.labs.dirContrastive', {
                  count: CONTRASTIVE_TRANSLATION_PAIRS.length,
                  defaultValue: 'Contrastive ({{count}})',
                }),
              },
            ] as const
          ).map((dir) => (
            <button
              key={dir.id}
              type="button"
              data-testid={`corpus-dir-${dir.id}`}
              onClick={() => onChangeCorpusDirection(dir.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                corpusDirection === dir.id
                  ? 'bg-[var(--panel-hover)] text-[var(--fg-heading)] border-[var(--border-strong)]'
                  : 'bg-[var(--panel)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
              }`}
            >
              {dir.label}
            </button>
          ))}
        </div>

        {corpusDirection === 'contrastive' && onRunContrastiveSuite ? (
          <div className="flex items-center gap-2">
            <select
              aria-label={t('benchmarks.labs.contrastiveEngineAria', {
                defaultValue: 'Engine for contrastive pairs test',
              })}
              value={selectedLabTranslatorId}
              onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] text-[var(--fg-heading)] font-semibold"
            >
              {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="run-contrastive-suite-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunContrastiveSuite(selectedLabTranslatorId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.runContrastiveBtn', {
                defaultValue: 'Test contrastive pairs',
              })}
            </button>
          </div>
        ) : (
          corpusDirection !== 'main' &&
          corpusDirection !== 'contrastive' &&
          onRunExtendedCorpusPack && (
            <div className="flex items-center gap-2">
              <select
                aria-label={t('benchmarks.labs.extendedCorpusEngineAria', {
                  defaultValue: 'Engine for Cross-Lang or Dictionary test',
                })}
                value={selectedLabTranslatorId}
                onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] text-[var(--fg-heading)] font-semibold"
              >
                {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name}{' '}
                    {tr.role === 'dictionary'
                      ? t('benchmarks.labs.dictionaryRoleSuffix', { defaultValue: '(Dictionary)' })
                      : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="run-extended-corpus-btn"
                disabled={Boolean(testingEngineId) || isBatchRunning}
                onClick={() => onRunExtendedCorpusPack(selectedLabTranslatorId, corpusDirection)}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                {corpusDirection === 'dictionary'
                  ? t('benchmarks.labs.testDictionaryBtn', { defaultValue: 'Test Dictionary (5 entries)' })
                  : t('benchmarks.labs.testCrossLangBtn', { defaultValue: 'Test Cross-Lang (4 pairs)' })}
              </button>
            </div>
          )
        )}
      </div>

      {corpusDirection === 'contrastive' ? (
        <div
          data-testid="contrastive-pairs-panel"
          className="flex flex-col gap-3"
        >
          {contrastiveResult ? (
            <div className="p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
              <span className="font-bold text-[var(--fg-heading)]">
                {t('benchmarks.labs.contrastiveSummaryTitle', {
                  engine: contrastiveResult.translatorId,
                  defaultValue: 'Minimal pairs result ({{engine}}):',
                })}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-emerald-400 font-bold">
                  {t('benchmarks.labs.passedCount', {
                    passed: contrastiveResult.passedPairs,
                    total: contrastiveResult.totalPairs,
                    defaultValue: 'Passed: {{passed}}/{{total}}',
                  })}
                </span>
                <span className="text-[var(--accent)] font-bold">
                  {contrastiveResult.scorePct}%
                </span>
                <span className="text-[var(--fg-dim)]">
                  {contrastiveResult.durationMs} ms
                </span>
              </div>
            </div>
          ) : (
            <span className="text-[11px] text-[var(--fg-dim)]">
              {t('benchmarks.labs.contrastiveDescription', {
                defaultValue:
                  'Minimal pairs (A ↔ B) verify model sensitivity to negation flips, quantifiers, grammatical gender, logical conditions, keybinds, and temporal order.',
              })}
            </span>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {CONTRASTIVE_TRANSLATION_PAIRS.map((pair) => {
              const resPair = contrastiveResult?.pairs.find((p) => p.pairId === pair.id);
              return (
                <div
                  key={pair.id}
                  data-testid={`contrastive-pair-card-${pair.id}`}
                  className={`p-2.5 rounded-xl border flex flex-col gap-1.5 text-[11px] ${
                    resPair
                      ? resPair.passed
                        ? 'bg-emerald-500/10 border-emerald-500/35'
                        : 'bg-rose-500/10 border-rose-500/35'
                      : 'bg-[var(--panel)] border-[var(--border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--fg-heading)]">
                      {pair.label}
                    </span>
                    {resPair && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold ${
                          resPair.passed
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {resPair.passed ? 'PASS' : 'FAIL'}
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-[var(--fg-dim)]">
                    <div>
                      <strong className="text-sky-400">A:</strong> {pair.variantA.sourceText}
                    </div>
                    <div>
                      <strong className="text-amber-400">B:</strong> {pair.variantB.sourceText}
                    </div>
                  </div>
                  {resPair && (
                    <div className="pt-1 border-t border-[var(--border)]/50 text-[10.5px] flex flex-col gap-0.5">
                      <div>
                        <span className="font-mono text-sky-300">→ A:</span>{' '}
                        <span className="text-[var(--fg)]">
                          {resPair.outA || t('benchmarks.labs.noneValue', { defaultValue: '(none)' })}
                        </span>
                      </div>
                      <div>
                        <span className="font-mono text-amber-300">→ B:</span>{' '}
                        <span className="text-[var(--fg)]">
                          {resPair.outB || t('benchmarks.labs.noneValue', { defaultValue: '(none)' })}
                        </span>
                      </div>
                      {resPair.issue && (
                        <span className="text-rose-300 font-semibold">{resPair.issue}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {corpusDirection === 'main' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'all',
                    label: t('benchmarks.labs.domainAll', {
                      count: TRANSLATION_BENCHMARK_CORPUS.length,
                      defaultValue: 'All ({{count}})',
                    }),
                  },
                  {
                    id: 'inplace_game_hud',
                    label: t('benchmarks.labs.domainHud', { defaultValue: 'Game HUD & Keybinds (3)' }),
                  },
                  {
                    id: 'dark_ui_buttons',
                    label: t('benchmarks.labs.domainDarkUi', { defaultValue: 'Dark UI / EN+DE (3)' }),
                  },
                  {
                    id: 'manga_ja',
                    label: t('benchmarks.labs.domainMangaJa', { defaultValue: 'Manga & VN JA (3)' }),
                  },
                  {
                    id: 'manhua_zh',
                    label: t('benchmarks.labs.domainManhuaZh', { defaultValue: 'Manhua Xianxia ZH (3)' }),
                  },
                  {
                    id: 'manhwa_ko',
                    label: t('benchmarks.labs.domainManhwaKo', { defaultValue: 'Manhwa System KO (3)' }),
                  },
                  {
                    id: 'rpg_items_tech',
                    label: t('benchmarks.labs.domainRpgTech', { defaultValue: 'RPG Lore & IT Logs (3)' }),
                  },
                  {
                    id: 'subtitles_srt_ass',
                    label: t('benchmarks.labs.domainSubtitles', { defaultValue: 'ASS Subtitles EN/FR (3)' }),
                  },
                  {
                    id: 'nordic_arabic_slavic',
                    label: t('benchmarks.labs.domainRtlSlavic', { defaultValue: 'RU / UK / AR RTL (3)' }),
                  },
                ] as const
              ).map((dom) => {
                const active = corpusDomainFilter === dom.id;
                return (
                  <button
                    key={dom.id}
                    type="button"
                    data-testid={`corpus-domain-${dom.id}`}
                    onClick={() => onChangeCorpusDomainFilter(dom.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--panel-hover)] text-[var(--fg-heading)] border-[var(--border-strong)]'
                        : 'bg-[var(--panel)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {dom.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[var(--panel)]/60 border border-[var(--border)] rounded-xl p-3">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-mono font-bold uppercase text-[var(--fg-dim)]">
                {t('benchmarks.labs.sourceTextLabel', {
                  lang: selectedCorpusSample.sourceLang.toUpperCase(),
                  defaultValue: 'Source Text ({{lang}})',
                })}
              </span>
              <p className="text-[13px] font-bold text-[var(--fg-heading)] select-text">
                {selectedCorpusSample.sourceText}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-mono font-bold uppercase text-emerald-400">
                {t('benchmarks.labs.referenceGroundTruth', {
                  defaultValue: 'Reference (Ground Truth)',
                })}
              </span>
              <p className="text-[13px] font-bold text-emerald-400 select-text">
                {selectedCorpusSample.referenceTranslation}
              </p>
            </div>
          </div>

          {llmJudgeError && (
            <div
              data-testid="llm-judge-error-banner"
              className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-300"
            >
              <div className="flex items-center gap-2">
                <Scale size={14} className="shrink-0" />
                <span>{llmJudgeError}</span>
              </div>
              {onNavigateSettings && (
                <button
                  type="button"
                  onClick={onNavigateSettings}
                  className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-amber-500/40 text-amber-300 font-bold text-[10.5px] cursor-pointer"
                >
                  {t('benchmarks.labs.openAiLlmSettings', {
                    defaultValue: 'Open AI/LLM Settings',
                  })}
                </button>
              )}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] text-[10.5px] font-bold uppercase text-[var(--fg-dim)]">
                  <th className="py-2 px-2">{t('benchmarks.labs.colEngine', { defaultValue: 'Engine' })}</th>
                  <th className="py-2 px-2">{t('benchmarks.labs.colOutput', { defaultValue: 'Output' })}</th>
                  <th className="py-2 px-2">{t('benchmarks.labs.colScore', { defaultValue: 'Score' })}</th>
                  <th className="py-2 px-2 text-end">chrF++</th>
                  <th className="py-2 px-2 text-end">{t('benchmarks.labs.colTerms', { defaultValue: 'Terms' })}</th>
                  <th className="py-2 px-2 text-end">ASS</th>
                  <th className="py-2 px-2 text-end">{t('benchmarks.metricHudFit', { defaultValue: 'HUD Fit' })}</th>
                  <th className="py-2 px-2">{t('benchmarks.labs.colLlmJudge', { defaultValue: 'LLM Judge' })}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]/60 text-[12px]">
                {corpusSampleEvaluations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-4 px-2 text-center text-[11.5px] text-[var(--fg-dim)]">
                      {t('benchmarks.labs.noCorpusOutputs', {
                        defaultValue:
                          'No measured outputs for this sample yet. Select an engine above and run a test on this PC.',
                      })}
                    </td>
                  </tr>
                ) : corpusSampleEvaluations.map((ev) => {
                  const judgeKey = `${ev.engineId}::${selectedCorpusSample.id}`;
                  const judgeEval = llmJudgeByKey[judgeKey];
                  const isJudging = evaluatingJudgeKey === judgeKey;
                  return (
                    <tr key={ev.engineId} className="hover:bg-[var(--panel-hover)]">
                      <td className="py-2 px-2 font-bold text-[var(--fg-heading)]">
                        <div className="flex items-center gap-2">
                          <EngineIcon id={ev.engineId} size={15} />
                          <span>{getCorpusEngineDisplayName(ev.engineId)}</span>
                        </div>
                      </td>
                      <td className="py-2 px-2 select-text text-[var(--fg)]">
                        <div className="flex flex-col gap-1">
                          <span>{ev.outputText}</span>
                          {(ev.isStubOrEcho || ev.polarityMismatch) && (
                            <div className="flex flex-wrap items-center gap-1">
                              {ev.isStubOrEcho && (
                                <span
                                  data-testid={`corpus-stub-badge-${ev.engineId}`}
                                  title={ev.stubReason}
                                  className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                >
                                  Stub/Echo:{' '}
                                  {ev.stubReason || t('benchmarks.labs.rejectedLabel', { defaultValue: 'rejected' })}
                                </span>
                              )}
                              {ev.polarityMismatch && (
                                <span
                                  data-testid={`corpus-polarity-badge-${ev.engineId}`}
                                  title={ev.polarityDetail}
                                  className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/40"
                                >
                                  {t('benchmarks.labs.invertedPolarity', {
                                    defaultValue: 'Inverted polarity',
                                  })}
                                  {ev.polarityDetail ? `: ${ev.polarityDetail}` : ''}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 font-mono font-bold tabular-nums">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] border ${getScoreCellColor(
                            ev.compositeScore
                          )}`}
                        >
                          {ev.compositeScore} {t('benchmarks.ptsUnit', { defaultValue: 'pts' })}
                        </span>
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] tabular-nums text-end">{ev.chrfScore}%</td>
                      <td className="py-2 px-2 font-mono text-[11px] tabular-nums text-end">{ev.termHitRatePct}%</td>
                      <td className="py-2 px-2 font-mono text-[11px] tabular-nums text-end">{ev.tagPreservationPct}%</td>
                      <td className="py-2 px-2 font-mono text-[11px] tabular-nums text-end whitespace-nowrap">
                        {ev.lengthRatio}x ({ev.hudFitScore}%)
                      </td>
                      <td className="py-2 px-2">
                        {judgeEval ? (
                          <div data-testid={`llm-judge-result-${ev.engineId}`} className="text-[10.5px] font-mono">
                            <span className="font-bold text-emerald-400">{judgeEval.judgeScore100}/100</span>{' '}
                            <span className="text-[var(--fg-dim)]">
                              (F:{judgeEval.fidelityScore}/5 N:{judgeEval.naturalnessScore}/5)
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`llm-judge-btn-${ev.engineId}`}
                            disabled={Boolean(evaluatingJudgeKey) || isBatchRunning}
                            onClick={() =>
                              onEvaluateLlmJudge(
                                selectedCorpusSample,
                                ev.engineId,
                                ev.outputText
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border)] text-[var(--fg-heading)] text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                          >
                            <Scale size={11} />
                            <span>
                              {isJudging
                                ? t('benchmarks.labs.judgingLlm', { defaultValue: 'Scoring...' })
                                : t('benchmarks.labs.judgeLlmBtn', { defaultValue: 'Judge LLM' })}
                            </span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* User Glossary Compliance Lab */}
      <div
        data-testid="glossary-compliance-lab"
        className="mt-2 pt-3 border-t border-[var(--border)] flex flex-col gap-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen size={15} className="text-[var(--accent)]" />
            <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
              {GLOSSARY_COMPLIANCE_PACKS[0].title}
            </h4>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label={t('benchmarks.labs.glossaryEngineAria', {
                defaultValue: 'Engine for RPG Glossary test',
              })}
              value={selectedLabTranslatorId}
              onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
              className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-heading)]"
            >
              {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                <option key={tr.id} value={tr.id}>{tr.name}</option>
              ))}
            </select>
            <button
              type="button"
              data-testid="run-glossary-compliance-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunGlossaryCompliance(selectedLabTranslatorId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.testGlossaryBtn', {
                defaultValue: 'Test Glossary (5 lines)',
              })}
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
          {GLOSSARY_COMPLIANCE_PACKS[0].glossary.map((g) => (
            <span
              key={g.sourceTerm}
              className="px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg)]"
            >
              {g.sourceTerm} → <strong className="text-[var(--accent)]">{g.displayTarget}</strong>
            </span>
          ))}
        </div>
        {glossaryResult && (
          <div
            data-testid="glossary-compliance-result"
            className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] font-mono text-[11px] tabular-nums"
          >
            <span>
              {t('benchmarks.labs.glossaryAdherenceLabel', { defaultValue: 'Glossary adherence:' })}{' '}
              <strong className="text-emerald-400">{glossaryResult.glossaryAdherencePct}%</strong> ({glossaryResult.termsMatched}/{glossaryResult.termsExpected})
            </span>
            <span>
              {t('benchmarks.labs.termConsistencyLabel', { defaultValue: 'Term consistency:' })}{' '}
              <strong className="text-sky-400">{glossaryResult.consistentTermsPct}%</strong>
            </span>
            <span>
              {t('benchmarks.labs.scoreColonLabel', { defaultValue: 'Score:' })}{' '}
              <strong className="text-[var(--accent)]">{glossaryResult.compositeScore}/100</strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
