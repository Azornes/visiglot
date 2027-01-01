import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Layers } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { EngineIcon } from '../common/EngineIcons';
import { BenchmarkTestButton } from './BenchmarkTestButton';
import type {
  HybridCropEvaluation,
  OcrEngineBenchmarkProfile,
  TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';

export interface AdvisorHybridAndDictionaryCardsProps {
  showHybridShowcase: boolean;
  hybridCombo: {
    recognizerId: string;
    recognizerName: string;
    estimatedWarmMs: number;
    projectedSeparationScore: number;
    projectedBoundsIoU: number;
    rationale: string;
  } | null;
  hybridRunResult: HybridCropEvaluation | null;
  layoutDetectors: OcrEngineBenchmarkProfile[];
  dictionaryEngines?: TranslatorEngineBenchmarkProfile[];
  testingEngineId: string | null;
  isBatchRunning: boolean;
  isStopping?: boolean;
  onStopTest?: () => void;
  onRunHybridPipeline: (recognizerId: string) => void;
  onOpenInspectorForDocLayout: () => void;
  onTestSingleTranslator: (engineId: string, silentToast?: boolean) => Promise<boolean>;
}

export const AdvisorHybridAndDictionaryCards: React.FC<AdvisorHybridAndDictionaryCardsProps> = ({
  showHybridShowcase,
  hybridCombo,
  hybridRunResult,
  layoutDetectors,
  dictionaryEngines,
  testingEngineId,
  isBatchRunning,
  isStopping,
  onStopTest,
  onRunHybridPipeline,
  onOpenInspectorForDocLayout,
  onTestSingleTranslator,
}) => {
  const { t } = useTranslation();
  const [isHybridExpanded, setIsHybridExpanded] = useState(false);

  const hybridRecognizerName = hybridCombo
    ? t(`benchmarks.ocrName.${hybridCombo.recognizerId.replace(/:/g, '_')}`, {
        defaultValue: hybridCombo.recognizerName,
      })
    : '';

  const rationaleText = hybridCombo
    ? t('benchmarks.advisor.hybridRationaleTemplate', {
        name: hybridRecognizerName,
        defaultValue: hybridCombo.rationale,
      })
    : '';

  return (
    <>
      {hybridCombo && (showHybridShowcase || layoutDetectors.length > 0) && (
        <div
          data-testid="hybrid-pipeline-card"
          className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-2.5"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] flex items-center justify-center text-[var(--fg-dim)] shrink-0 mt-0.5">
                <Layers size={15} />
              </div>
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)]">
                    {t('benchmarks.advisor.hybridBadge', { defaultValue: '2-STAGE HYBRID' })}
                  </span>
                  <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                    <bdi dir="ltr">PP-DocLayout-S + {hybridRecognizerName}</bdi>
                  </span>
                  <span className="text-[10.5px] font-mono tabular-nums text-[var(--fg-dim)]">
                    {t('benchmarks.advisor.hybridStats', {
                      warmMs: hybridCombo.estimatedWarmMs,
                      sep: hybridCombo.projectedSeparationScore,
                      iou: hybridCombo.projectedBoundsIoU,
                      defaultValue: 'Warm ~{{warmMs}} ms • Separation {{sep}}% • IoU ~{{iou}}%',
                    })}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--fg-dim)] line-clamp-2 leading-snug" title={rationaleText}>
                  {rationaleText}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0 text-[11px] font-medium">
              <button
                type="button"
                data-testid="run-hybrid-pipeline-btn"
                disabled={Boolean(testingEngineId) || isBatchRunning}
                onClick={() => onRunHybridPipeline(hybridCombo.recognizerId)}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] font-semibold cursor-pointer transition-colors whitespace-nowrap"
              >
                {t('benchmarks.advisor.testHybridBtn', { defaultValue: 'Test 2-Stage Hybrid' })}
              </button>
              <button
                type="button"
                onClick={onOpenInspectorForDocLayout}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] font-semibold cursor-pointer transition-colors whitespace-nowrap"
              >
                {t('benchmarks.advisor.inspectorBtn', { defaultValue: 'Inspector' })}
              </button>
              <button
                type="button"
                data-testid="toggle-hybrid-details-btn"
                onClick={() => setIsHybridExpanded((v) => !v)}
                className="px-2 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>{t('benchmarks.advisor.detailsBtn', { defaultValue: 'Details' })}</span>
                {isHybridExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>
          </div>

          {isHybridExpanded && (
            <div className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-1.5">
              {layoutDetectors.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {layoutDetectors.map((det) => (
                    <span
                      key={det.id}
                      data-testid={`layout-detector-chip-${det.id}`}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg-dim)]"
                    >
                      {t('benchmarks.advisor.layoutDetectorChip', {
                        name: det.name,
                        done: det.testedScenesCount,
                        total: det.totalScenesCount,
                        iou: det.scores.boundsIoU,
                        warmMs: det.warmP50Ms || det.avgLatencyMs,
                        defaultValue:
                          '{{name}}: Coverage {{done}}/{{total}} • IoU {{iou}}% • Warm {{warmMs}}ms',
                      })}
                    </span>
                  ))}
                </div>
              )}
              {layoutDetectors.length === 0 && (
                <p className="text-[11px] text-[var(--fg-dim)] leading-relaxed">
                  {hybridCombo.rationale}
                </p>
              )}
            </div>
          )}

          {hybridRunResult && (
            <div
              data-testid="hybrid-run-result-strip"
              className="pt-2 border-t border-purple-500/25 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums"
            >
              <span className="text-[var(--fg-heading)]">
                {t('benchmarks.advisor.hybridMeasuredLive', {
                  scene: hybridRunResult.sceneId,
                  detector: hybridRunResult.detectorId,
                  recognizer: hybridRunResult.recognizerId,
                  defaultValue: 'Measured live ({{scene}} • {{detector}} + {{recognizer}}):',
                })}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-emerald-400 font-bold">
                  {t('benchmarks.advisor.hybridScoreVal', {
                    score: hybridRunResult.hybridScore,
                    defaultValue: 'Score: {{score}}/100',
                  })}
                </span>
                <span className="text-[var(--fg)]">
                  {t('benchmarks.advisor.hybridCroppedTextVal', {
                    pct: hybridRunResult.croppedTextAccuracyPct,
                    done: hybridRunResult.cropSuccessCount,
                    total: hybridRunResult.cropTotalCount,
                    defaultValue: 'Cropped text: {{pct}}% ({{done}}/{{total}})',
                  })}
                </span>
                <span className="text-[var(--fg)]">
                  {t('benchmarks.advisor.hybridTimeVal', {
                    ms: hybridRunResult.totalWarmMs,
                    defaultValue: 'Time: {{ms}} ms',
                  })}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {(dictionaryEngines?.length ?? 0) > 0 && (
        <div
          data-testid="dictionary-engines-card"
          className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3 flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <BookOpen size={15} className="text-[var(--fg-dim)] shrink-0" />
              <h3 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.dictionarySectionTitle', {
                  defaultValue: 'Context dictionaries & terms (single words)',
                })}
              </h3>
              <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                ({dictionaryEngines?.length ?? 0})
              </span>
              <span className="text-[9.5px] font-medium uppercase px-1.5 py-0.5 rounded bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)]">
                {t('benchmarks.advisor.dictionaryBadge', { defaultValue: 'DICTIONARY' })}
              </span>
            </div>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {t('benchmarks.advisor.dictionaryRoleNote', {
                defaultValue:
                  'Separate role: excluded from full-sentence MT translator rankings',
              })}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {dictionaryEngines?.map((dict) => (
              <div
                key={dict.id}
                data-testid={`dictionary-engine-card-${dict.id}`}
                className="p-2.5 rounded-xl bg-[var(--control-bg)]/45 border border-[var(--border)] flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                    <EngineIcon id={dict.id} size={15} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[12px] font-bold text-[var(--fg-heading)] truncate">
                      {dict.name}
                    </span>
                    <span className="text-[10.5px] text-[var(--fg-dim)] truncate">
                      {dict.dictionaryScore !== null && dict.dictionaryScore !== undefined
                        ? t('benchmarks.advisor.dictionaryQualityVal', {
                            score: dict.dictionaryScore,
                            done: dict.dictionaryTestedCount ?? 0,
                            defaultValue: 'Entry quality: {{score}}/100 ({{done}}/5)',
                          })
                        : dict.specialization}
                    </span>
                  </div>
                </div>

                <BenchmarkTestButton
                  engineId={dict.id}
                  testingEngineId={testingEngineId}
                  isStopping={isStopping}
                  isBatchRunning={isBatchRunning}
                  testActionLabel={
                    dict.tested
                      ? t('common.refresh', { defaultValue: 'Refresh' })
                      : t('benchmarks.advisor.testDictionaryBtn', {
                          defaultValue: 'Test dictionary',
                        })
                  }
                  onTest={() => onTestSingleTranslator(dict.id)}
                  onStopTest={onStopTest ?? (() => {})}
                  size="sm"
                  className="shrink-0"
                  data-testid={`test-dict-${dict.id}`}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
