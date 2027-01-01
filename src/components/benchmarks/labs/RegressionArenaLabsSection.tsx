import React from 'react';
import { Cpu, GitCompare, Scale, Swords, Trophy, Upload } from 'lucide-react';
import { useTranslation } from '../../../i18n';
import type { LiveRunnerTabProps } from '../LiveRunnerTab';

export type RegressionArenaLabsSectionProps = Pick<
  LiveRunnerTabProps,
  | 'isBatchRunning'
  | 'evaluatingJudgeKey'
  | 'snapshotDiffReport'
  | 'onCaptureBaselineSnapshot'
  | 'onUploadBaselineSnapshot'
  | 'blindPair'
  | 'blindMatchesCount'
  | 'lastRevealedMatch'
  | 'blindEloStandings'
  | 'onVoteBlindAb'
  | 'onResetBlindAb'
  | 'onNextBlindSeed'
  | 'pairwiseJudgeResult'
  | 'isRunningPairwiseJudge'
  | 'onRunPairwiseLlmJudge'
  | 'resourceDelta'
  | 'onSampleResourceMetrics'
>;

export const RegressionArenaLabsSection: React.FC<RegressionArenaLabsSectionProps> = ({
  isBatchRunning,
  evaluatingJudgeKey,
  snapshotDiffReport,
  onCaptureBaselineSnapshot,
  onUploadBaselineSnapshot,
  blindPair,
  blindMatchesCount,
  lastRevealedMatch,
  blindEloStandings,
  onVoteBlindAb,
  onResetBlindAb,
  onNextBlindSeed,
  pairwiseJudgeResult,
  isRunningPairwiseJudge = false,
  onRunPairwiseLlmJudge,
  resourceDelta,
  onSampleResourceMetrics,
}) => {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="flex flex-col gap-4">
        <div
          data-testid="snapshot-diff-lab"
          className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
            <div className="flex items-center gap-2">
              <GitCompare size={15} className="text-[var(--accent)]" />
              <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.labs.snapshotDiffTitle', {
                  defaultValue: 'JSON Regression Diff ("Before vs After")',
                })}
              </h3>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="capture-baseline-snapshot-btn"
              onClick={onCaptureBaselineSnapshot}
              className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <GitCompare size={13} />
              <span>
                {t('benchmarks.labs.saveBaselineBtn', { defaultValue: 'Save State as "Before"' })}
              </span>
            </button>
            <label className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
              <Upload size={13} />
              <span>{t('benchmarks.labs.loadJsonBtn', { defaultValue: 'Load .json' })}</span>
              <input
                type="file"
                accept=".json"
                data-testid="upload-baseline-snapshot-input"
                onChange={onUploadBaselineSnapshot}
                className="hidden"
              />
            </label>
          </div>

          {snapshotDiffReport && (
            <div data-testid="snapshot-diff-report" className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.avgDeltaOverall', { defaultValue: 'Avg. Δ Overall' })}
                </span>
                <span className="font-bold">
                  {snapshotDiffReport.avgScoreDelta >= 0 ? '+' : ''}
                  {snapshotDiffReport.avgScoreDelta} {t('benchmarks.ptsUnit', { defaultValue: 'pts' })}
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.avgDeltaP50', { defaultValue: 'Avg. Δ P50' })}
                </span>
                <span className="font-bold text-sky-400">
                  {snapshotDiffReport.avgP50DeltaMs >= 0 ? '+' : ''}
                  {snapshotDiffReport.avgP50DeltaMs} ms
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.improvedLabel', { defaultValue: 'Improved' })}
                </span>
                <span className="font-bold text-emerald-400">{snapshotDiffReport.improvedCount}</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.regressionsLabel', { defaultValue: 'Regressions' })}
                </span>
                <span className={`font-bold ${snapshotDiffReport.regressedCount > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                  {snapshotDiffReport.regressedCount}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Point 1: Process RAM & CPU Telemetry Card */}
        <div
          data-testid="resource-telemetry-lab"
          className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
            <div className="flex items-center gap-2">
              <Cpu size={15} className="text-[var(--accent)]" />
              <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
                {t('benchmarks.labs.processTelemetryTitle', {
                  defaultValue: 'Process Telemetry: RAM (RSS / Peak) & CPU Time',
                })}
              </h3>
            </div>
            <button
              type="button"
              onClick={onSampleResourceMetrics}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.refreshTelemetryBtn', { defaultValue: 'Refresh Telemetry' })}
            </button>
          </div>
          {resourceDelta ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">Working Set (RSS)</span>
                <span className="font-bold text-emerald-400">
                  {resourceDelta.rssAfterMb} MB (Δ{resourceDelta.rssDeltaMb >= 0 ? '+' : ''}
                  {resourceDelta.rssDeltaMb})
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.peakRssLabel', { defaultValue: 'Peak RSS' })}
                </span>
                <span className="font-bold text-sky-400">{resourceDelta.peakRssMb} MB</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.cpuTimeLabel', { defaultValue: 'CPU Time' })}
                </span>
                <span className="font-bold text-amber-400">
                  {resourceDelta.cpuDeltaMs} ms ({resourceDelta.cpuUtilizationPct}%)
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.resourceFootprintLabel', { defaultValue: 'Resource Footprint' })}
                </span>
                <span className="font-bold text-[var(--accent)]">
                  {resourceDelta.memoryFootprintScore}/100
                </span>
              </div>
            </div>
          ) : (
            <span className="text-[11px] text-[var(--fg-dim)]">
              {t('benchmarks.labs.processTelemetryDesc', {
                defaultValue:
                  'Measures native RAM overhead (Working Set / VmRSS) and CPU time before and after running an OCR/translator engine.',
              })}
            </span>
          )}
        </div>
      </div>

      <div
        data-testid="blind-ab-arena"
        className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
          <div className="flex items-center gap-2">
            <Swords size={15} className="text-[var(--accent)]" />
            <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.labs.blindArenaTitle', {
                count: blindMatchesCount,
                defaultValue: 'Blind A/B Test & Elo Ranking ({{count}})',
              })}
            </h3>
          </div>
          {blindMatchesCount > 0 && (
            <button
              type="button"
              onClick={onResetBlindAb}
              className="px-2 py-0.5 rounded bg-[var(--panel)] border border-[var(--border)] text-[10px] font-bold text-[var(--fg-dim)] cursor-pointer"
            >
              {t('benchmarks.labs.resetEloBtn', { defaultValue: 'Reset Elo' })}
            </button>
          )}
        </div>

        {blindPair ? (
          <>
            <div className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[12px] font-semibold">
              {blindPair.sample.sourceText}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div data-testid="blind-ab-option-a" className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex flex-col justify-between gap-2">
                <span className="text-[10px] font-mono font-bold text-sky-400">
                  {t('benchmarks.labs.blindHiddenA', { defaultValue: 'A (Hidden)' })}
                </span>
                <p className="text-[11.5px]">{blindPair.outputA}</p>
                <button
                  type="button"
                  data-testid="blind-vote-a"
                  onClick={() => onVoteBlindAb('a')}
                  className="px-2 py-1 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t('benchmarks.labs.chooseABtn', { defaultValue: 'Choose A' })}
                </button>
              </div>
              <div data-testid="blind-ab-option-b" className="p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex flex-col justify-between gap-2">
                <span className="text-[10px] font-mono font-bold text-amber-400">
                  {t('benchmarks.labs.blindHiddenB', { defaultValue: 'B (Hidden)' })}
                </span>
                <p className="text-[11.5px]">{blindPair.outputB}</p>
                <button
                  type="button"
                  data-testid="blind-vote-b"
                  onClick={() => onVoteBlindAb('b')}
                  className="px-2 py-1 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t('benchmarks.labs.chooseBBtn', { defaultValue: 'Choose B' })}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="blind-vote-tie"
                  onClick={() => onVoteBlindAb('tie')}
                  className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--border)] font-bold cursor-pointer"
                >
                  {t('benchmarks.labs.tieBtn', { defaultValue: 'Tie' })}
                </button>
                <button
                  type="button"
                  onClick={onNextBlindSeed}
                  className="px-2.5 py-1 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-dim)] cursor-pointer"
                >
                  {t('benchmarks.labs.skipBtn', { defaultValue: 'Skip' })}
                </button>
                {onRunPairwiseLlmJudge && (
                  <button
                    type="button"
                    data-testid="run-pairwise-swap-judge-btn"
                    disabled={isRunningPairwiseJudge || Boolean(evaluatingJudgeKey) || isBatchRunning}
                    onClick={onRunPairwiseLlmJudge}
                    className="px-2.5 py-1 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    <Scale size={11} />
                    <span>
                      {isRunningPairwiseJudge
                        ? t('benchmarks.labs.testingPairwiseSwap', {
                            defaultValue: 'Testing A/B ↔ B/A...',
                          })
                        : t('benchmarks.labs.runPairwiseJudgeBtn', {
                            defaultValue: 'Judge with LLM (A/B ↔ B/A Swap)',
                          })}
                    </span>
                  </button>
                )}
              </div>
              {lastRevealedMatch && (
                <span className="font-mono text-emerald-400 font-bold">
                  A={lastRevealedMatch.engineAId} vs B={lastRevealedMatch.engineBId}
                </span>
              )}
            </div>
            {pairwiseJudgeResult && (
              <div
                data-testid="pairwise-swap-judge-result"
                className={`p-2.5 rounded-lg border text-[10.5px] flex flex-col gap-1 ${
                  pairwiseJudgeResult.positionBiasDetected
                    ? 'bg-amber-500/12 border-amber-500/40 text-amber-200'
                    : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono font-bold">
                  <span>
                    {t('benchmarks.labs.finalVerdictLabel', { defaultValue: 'Final verdict:' })}{' '}
                    {pairwiseJudgeResult.finalWinner === 'a'
                      ? `A (${pairwiseJudgeResult.engineA})`
                      : pairwiseJudgeResult.finalWinner === 'b'
                        ? `B (${pairwiseJudgeResult.engineB})`
                        : t('benchmarks.labs.tieVerdict', { defaultValue: 'Tie' })}
                  </span>
                  <span>
                    {t('benchmarks.labs.passSwapSummary', {
                      pass1: pairwiseJudgeResult.pass1Winner.toUpperCase(),
                      pass2: pairwiseJudgeResult.pass2SwappedWinner.toUpperCase(),
                      defaultValue: 'Pass 1: {{pass1}} • Pass 2 (swapped): {{pass2}}',
                    })}
                  </span>
                </div>
                <span className="font-semibold">{pairwiseJudgeResult.confidenceNote}</span>
                <span className="text-[10px] text-[var(--fg-dim)]">
                  Pass 1: {pairwiseJudgeResult.pass1Reason} | Pass 2: {pairwiseJudgeResult.pass2Reason}
                </span>
              </div>
            )}
            <div data-testid="blind-elo-standings" className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono tabular-nums pt-1 border-t border-[var(--border)]/60">
              <Trophy size={12} className="text-amber-400" />
              {blindEloStandings.slice(0, 4).map((row, idx) => (
                <span key={row.engineId}>
                  #{idx + 1} {row.engineId}: <strong>{row.rating}</strong>
                </span>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};
