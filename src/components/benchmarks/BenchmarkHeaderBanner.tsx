import React from 'react';
import {
  Award,
  BarChart3,
  Eye,
  Mic,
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
import { Switch } from '../../shared-ui';
import type { SnapshotModalTab } from './SnapshotDiffModal';

export type BenchmarkSubTab = 'advisor' | 'charts' | 'inspector' | 'runner' | 'voices';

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
  includeSimulated?: boolean;
  onToggleIncludeSimulated?: (val: boolean) => void;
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
  includeSimulated = false,
  onToggleIncludeSimulated,
  testingProgressText,
  testingEngineId,
  isBatchRunning,
  isStopping,
  onStopTest,
}) => {
  const { t } = useTranslation();

  return (
    <>
      <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl px-3.5 py-2.5 flex flex-col gap-2 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)] shrink-0">
              <BarChart3 size={16} />
            </div>
            <div className="flex flex-col gap-0 min-w-0">
              <h1 className="text-[14.5px] font-bold text-[var(--fg-heading)] leading-tight truncate">
                {t('benchmarks.title', {
                  defaultValue: 'Real Benchmark Center (OCR, In-Place Layout & Translators)',
                })}
              </h1>
              {activeSubTab !== 'voices' && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[var(--fg-dim)] tabular-nums">
                  <span data-testid="header-tested-badge" className="font-medium text-[var(--fg)]">
                    <bdi dir="ltr">
                      {t('benchmarks.headerTestedBadge', {
                        ocr: testedOcrCount,
                        tr: testedTranslatorCount,
                        defaultValue: `${testedOcrCount} OCR • ${testedTranslatorCount} Translators`,
                      })}
                    </bdi>
                  </span>
                  {availabilitySummary.totalNeedsKey > 0 && (
                    <>
                      <span aria-hidden="true" className="opacity-40">·</span>
                      <span
                        data-testid="header-needs-key-badge"
                        title={t('benchmarks.headerNeedsKeyTooltip', {
                          defaultValue: 'Engines requiring an API key configured in Settings before benchmarking',
                        })}
                      >
                        {t('benchmarks.headerNeedsKeyBadge', {
                          count: availabilitySummary.totalNeedsKey,
                          defaultValue: `API key: ${availabilitySummary.totalNeedsKey}`,
                        })}
                      </span>
                    </>
                  )}
                  {availabilitySummary.totalBlocked > 0 && (
                    <>
                      <span aria-hidden="true" className="opacity-40">·</span>
                      <span
                        data-testid="header-blocked-badge"
                        title={t('benchmarks.headerBlockedTooltip', {
                          defaultValue: 'Free web scrapers currently blocked upstream (WAF/rate limit/region)',
                        })}
                      >
                        {t('benchmarks.headerBlockedBadge', {
                          count: availabilitySummary.totalBlocked,
                          defaultValue: `Blocked: ${availabilitySummary.totalBlocked}`,
                        })}
                      </span>
                    </>
                  )}
                  {(availabilitySummary.totalPending + availabilitySummary.totalNeedsKey + availabilitySummary.totalBlocked) > 0 && (
                    <>
                      <span aria-hidden="true" className="opacity-40">·</span>
                      <span
                        data-testid="header-pending-badge"
                        title={t('benchmarks.headerPendingTooltip', {
                          defaultValue: 'Installed engines awaiting their first measurement on this PC',
                        })}
                      >
                        {t('benchmarks.headerPendingBadge', {
                          count:
                            availabilitySummary.totalPending +
                            availabilitySummary.totalNeedsKey +
                            availabilitySummary.totalBlocked,
                          defaultValue: `Pending: ${
                            availabilitySummary.totalPending +
                            availabilitySummary.totalNeedsKey +
                            availabilitySummary.totalBlocked
                          }`,
                        })}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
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
              {includeSimulated && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-amber-400"
                  title={t('benchmarks.mockToggleActiveHint', {
                    defaultValue: 'Browser simulations (Mock) enabled',
                  })}
                  aria-label={t('benchmarks.mockToggleActiveHint', {
                    defaultValue: 'Browser simulations (Mock) enabled',
                  })}
                />
              )}
              {showMethodology ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>
        </div>

        {showMethodology && (
          <div
            data-testid="methodology-details"
            className="text-[12px] text-[var(--fg-dim)] leading-relaxed bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-lg px-3 py-2.5 flex flex-col gap-2.5"
          >
            <p>
              {t('benchmarks.methodologyBody', {
                defaultValue:
                  'All numerical scores come exclusively from real engine runs. Untested engines appear as Pending, engines without an API key or local server require setup in Settings, and some free web scrapers may be blocked upstream by WAF/Cloudflare.',
              })}
            </p>
            {onToggleIncludeSimulated && (
              <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2">
                <div
                  data-testid="advisor-include-simulated-label"
                  className="inline-flex items-center gap-2 text-[11.5px] font-medium text-[var(--fg)]"
                >
                  <Switch
                    checked={includeSimulated}
                    onChange={onToggleIncludeSimulated}
                    aria-label={t('benchmarks.includeSimulatedToggle', {
                      defaultValue: 'Include browser simulations (Mock)',
                    })}
                  />
                  <span>
                    {t('benchmarks.includeSimulatedToggle', {
                      defaultValue: 'Include browser simulations (Mock)',
                    })}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sub-navigation Tabs — flat borderless bar separated by divider */}
        <div
          className="flex flex-wrap items-center gap-1 pt-2 border-t border-[var(--border)]/60"
          role="tablist"
          aria-label={t('benchmarks.tabsAria', { defaultValue: 'Benchmark module sections' })}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'advisor'}
            data-testid="benchmark-tab-advisor"
            onClick={() => onSelectSubTab('advisor')}
            className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'advisor'
                ? 'bg-[var(--control-bg)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] border border-transparent'
            }`}
          >
            <Award size={13} className={activeSubTab === 'advisor' ? 'text-[var(--accent)]' : ''} />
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
            className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'charts'
                ? 'bg-[var(--control-bg)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] border border-transparent'
            }`}
          >
            <Radar size={13} className={activeSubTab === 'charts' ? 'text-[var(--accent)]' : ''} />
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
            className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'inspector'
                ? 'bg-[var(--control-bg)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] border border-transparent'
            }`}
          >
            <Eye size={13} className={activeSubTab === 'inspector' ? 'text-[var(--accent)]' : ''} />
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
            className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'runner'
                ? 'bg-[var(--control-bg)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] border border-transparent'
            }`}
          >
            <Play size={13} className={activeSubTab === 'runner' ? 'text-[var(--accent)]' : ''} />
            <span>
              {t('benchmarks.tabRunner', {
                defaultValue: 'Live Runner & Corpus',
              })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'voices'}
            data-testid="benchmark-tab-voices"
            onClick={() => onSelectSubTab('voices')}
            className={`px-2.5 py-1 rounded-lg text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
              activeSubTab === 'voices'
                ? 'bg-[var(--control-bg)] text-[var(--fg-heading)] shadow-xs border border-[var(--border-strong)]'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)] border border-transparent'
            }`}
          >
            <Mic size={13} className={activeSubTab === 'voices' ? 'text-[var(--accent)]' : ''} />
            <span>
              {t('benchmarks.tabVoices', {
                defaultValue: 'Voices & LoRA',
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
                  defaultValue: 'Stop testing this engine',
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
