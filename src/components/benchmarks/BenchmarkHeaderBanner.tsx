import React from 'react';
import {
  Award,
  BarChart3,
  Eye,
  Play,
  Radar,
  RefreshCw,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Square,
  GitCompareArrows,
  FileCode2,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { SnapshotModalTab } from './SnapshotDiffModal';

export type BenchmarkSubTab = 'advisor' | 'charts' | 'inspector' | 'runner';

export interface BenchmarkAvailabilitySummary {
  ocrTested: number;
  trTested: number;
  totalNeedsKey: number;
  totalBlocked: number;
  totalPending: number;
}

export interface BenchmarkHeaderBannerProps {
  activeSubTab: BenchmarkSubTab;
  onSelectSubTab: (tab: BenchmarkSubTab) => void;
  testedOcrCount: number;
  testedTranslatorCount: number;
  availabilitySummary: BenchmarkAvailabilitySummary;
  baselineSnapshotJson: string | null;
  onOpenSnapshotModal: (tab: SnapshotModalTab) => void;
  showMethodology: boolean;
  onToggleMethodology: () => void;
  testingProgressText: string;
  testingEngineId: string | null;
  isBatchRunning: boolean;
  isStopping: boolean;
  onStopTest: () => void;
}

export const BenchmarkHeaderBanner: React.FC<BenchmarkHeaderBannerProps> = ({
  activeSubTab,
  onSelectSubTab,
  testedOcrCount,
  testedTranslatorCount,
  availabilitySummary,
  baselineSnapshotJson,
  onOpenSnapshotModal,
  showMethodology,
  onToggleMethodology,
  testingProgressText,
  testingEngineId,
  isBatchRunning,
  isStopping,
  onStopTest,
}) => {
  const { t } = useTranslation();

  return (
    <>
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 md:p-4 flex flex-col gap-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0">
              <BarChart3 size={18} />
            </div>
            <h1 className="text-[15.5px] font-bold text-[var(--fg-heading)]">
              {t('benchmarks.title', {
                defaultValue: 'Real Benchmark Center (OCR, In-Place Layout & Translators)',
              })}
            </h1>
            <span
              data-testid="header-tested-badge"
              className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 tabular-nums"
            >
              {t('benchmarks.headerTestedBadge', {
                ocr: testedOcrCount,
                tr: testedTranslatorCount,
                defaultValue: `${testedOcrCount} OCR • ${testedTranslatorCount} Translators`,
              })}
            </span>
            {availabilitySummary.totalNeedsKey > 0 && (
              <span
                data-testid="header-needs-key-badge"
                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 tabular-nums"
              >
                {t('benchmarks.headerNeedsKeyBadge', {
                  count: availabilitySummary.totalNeedsKey,
                  defaultValue: `API key: ${availabilitySummary.totalNeedsKey}`,
                })}
              </span>
            )}
            {availabilitySummary.totalBlocked > 0 && (
              <span
                data-testid="header-blocked-badge"
                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 tabular-nums"
              >
                {t('benchmarks.headerBlockedBadge', {
                  count: availabilitySummary.totalBlocked,
                  defaultValue: `Blocked: ${availabilitySummary.totalBlocked}`,
                })}
              </span>
            )}
            {availabilitySummary.totalPending > 0 && (
              <span
                data-testid="header-pending-badge"
                className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 tabular-nums"
              >
                {t('benchmarks.headerPendingBadge', {
                  count: availabilitySummary.totalPending,
                  defaultValue: `Pending: ${availabilitySummary.totalPending}`,
                })}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="open-snapshot-diff-btn"
              onClick={() => onOpenSnapshotModal('diff')}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <GitCompareArrows size={13} className="text-[var(--accent)]" />
              <span>
                {t('benchmarks.snapshotDiff.headerBtnDiff', {
                  defaultValue: 'Before vs After Diff',
                })}
              </span>
              {baselineSnapshotJson && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              data-testid="open-markdown-report-btn"
              onClick={() => onOpenSnapshotModal('markdown')}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FileCode2 size={13} className="text-[var(--accent)]" />
              <span>
                {t('benchmarks.snapshotDiff.headerBtnMarkdown', {
                  defaultValue: 'Markdown',
                })}
              </span>
            </button>

            <button
              type="button"
              data-testid="toggle-methodology-btn"
              onClick={onToggleMethodology}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg-heading)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <HelpCircle size={13} className="text-[var(--accent)]" />
              <span>{t('benchmarks.howWeMeasure', { defaultValue: 'How we measure' })}</span>
              {showMethodology ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>
        </div>

        {showMethodology && (
          <p
            data-testid="methodology-details"
            className="text-[12px] text-[var(--fg-dim)] leading-relaxed bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-lg px-3 py-2"
          >
            {t('benchmarks.methodologyBody', {
              defaultValue:
                'All numerical scores come exclusively from real engine runs. Untested engines appear as Pending, engines without an API key or local server require setup in Settings, and some free web scrapers may be blocked upstream by WAF/Cloudflare.',
            })}
          </p>
        )}

        {/* Sub-navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5 bg-[var(--control-bg)] p-1 rounded-xl border border-[var(--border)] w-fit max-w-full"
          role="tablist"
          aria-label={t('benchmarks.tabsAria', { defaultValue: 'Benchmark module sections' })}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'advisor'}
            data-testid="benchmark-tab-advisor"
            onClick={() => onSelectSubTab('advisor')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'advisor'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Award size={14} />
            <span>
              {t('benchmarks.tabAdvisor', {
                defaultValue: 'Advisor & Task Podium',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'charts'}
            data-testid="benchmark-tab-charts"
            onClick={() => onSelectSubTab('charts')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'charts'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Radar size={14} />
            <span>
              {t('benchmarks.tabCharts', {
                defaultValue: 'Charts & Task Matrix',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'inspector'}
            data-testid="benchmark-tab-inspector"
            onClick={() => onSelectSubTab('inspector')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'inspector'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Eye size={14} />
            <span>
              {t('benchmarks.tabInspector', {
                defaultValue: 'Overlay & Ghosting Inspector',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'runner'}
            data-testid="benchmark-tab-runner"
            onClick={() => onSelectSubTab('runner')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'runner'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
            }`}
          >
            <Play size={14} />
            <span>
              {t('benchmarks.tabRunner', {
                defaultValue: 'Live Runner & Corpus',
              })}
            </span>
          </button>
        </div>
      </div>

      {/* Live Progress Banner when an engine is currently being tested */}
      {testingProgressText && (
        <div className="bg-[var(--accent)]/15 border border-[var(--accent)] rounded-xl p-3 flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-2.5 text-[12.5px] font-bold text-[var(--fg-heading)]">
            <RefreshCw size={16} className="animate-spin text-[var(--accent)] shrink-0" />
            <span>{testingProgressText}</span>
          </div>
          <div className="flex items-center gap-2">
            {(Boolean(testingEngineId) || isBatchRunning) && (
              <button
                type="button"
                data-testid="stop-active-test-banner-btn"
                onClick={onStopTest}
                disabled={isStopping}
                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 border border-red-500 text-white font-bold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                title={t('benchmarks.clickToStop', {
                  defaultValue: 'Click to stop testing this engine',
                })}
              >
                <Square size={10} className="fill-current" />
                <span>
                  {isStopping
                    ? t('benchmarks.stoppingTest', { defaultValue: 'Stopping...' })
                    : t('benchmarks.stopTestBtn', { defaultValue: 'Stop' })}
                </span>
              </button>
            )}
            <span className="text-[11px] font-mono text-[var(--accent)]">
              {t('benchmarks.realMeasurementRunning', {
                defaultValue: 'Running real measurement...',
              })}
            </span>
          </div>
        </div>
      )}
    </>
  );
};
