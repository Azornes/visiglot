import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Download,
  FileCode2,
  FileJson,
  GitCompareArrows,
  LineChart,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { CopyButton, downloadTextFile, EmptyState, Modal, soundEffects } from '../../shared-ui';
import {
  BENCHMARK_SCHEMA_VERSION,
  exportAllMeasuredBenchmarksJson,
  type HardwareTelemetryInfo,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';
import { estimateEngineCost } from '../../services/benchmarkEnhancements';
import {
  buildEnhancedSnapshotRowsFromProfiles,
  computeDetailedSnapshotDiff,
  formatEnhancedMarkdownReport,
  parseSnapshotJsonToEnhancedRows,
  serializeEnhancedSnapshotJson,
  type DetailedSnapshotDiffReport,
  type ParsedBenchmarkSnapshot,
  type SnapshotDeltaStatus,
  type SnapshotEngineKind,
} from '../../services/benchmarkSnapshotDiff';

import { BenchmarkTrendsPanel } from './BenchmarkTrendsPanel';

export type SnapshotModalTab = 'diff' | 'markdown' | 'trends';

export interface SnapshotDiffModalProps {
  isOpen: boolean;
  activeTab: SnapshotModalTab;
  onChangeTab: (tab: SnapshotModalTab) => void;
  onClose: () => void;
  ocrProfiles: readonly OcrEngineBenchmarkProfile[];
  translatorProfiles: readonly TranslatorEngineBenchmarkProfile[];
  baselineSnapshotJson: string | null;
  baselineSnapshotLabel: string;
  onCaptureCurrentBaseline: () => void;
  onSetBaselineSnapshot: (json: string, label: string) => void;
  onClearBaselineSnapshot: () => void;
  useCaseTitle: string;
  hardwareInfo: HardwareTelemetryInfo;
  e2eSummary?: {
    ocrName: string;
    translatorName: string;
    combinedScore: number;
    estimatedWarmLatencyMs: number;
  } | null;
  audioSummary?: {
    stt?: { engineId: string; sttScore: number; avgAccuracyPct: number; avgRealTimeFactor: number } | null;
    tts?: { engineId: string; ttsScore: number; avgSynthesisMs: number; avgCharsPerSec: number } | null;
    dubbing?: { engineId: string; asrEngineId: string; dubbingScore: number; slotFitPct: number; avgAsrFidelityPct: number; avgLufs: number } | null;
  } | null;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function formatSignedNumber(value: number, suffix = ''): string {
  if (value > 0) return `+${value}${suffix}`;
  return `${value}${suffix}`;
}

export const SnapshotDiffModal: React.FC<SnapshotDiffModalProps> = ({
  isOpen,
  activeTab,
  onChangeTab,
  onClose,
  ocrProfiles,
  translatorProfiles,
  baselineSnapshotJson,
  baselineSnapshotLabel,
  onCaptureCurrentBaseline,
  onSetBaselineSnapshot,
  onClearBaselineSnapshot,
  useCaseTitle,
  hardwareInfo,
  e2eSummary,
  audioSummary,
  onShowToast,
}) => {
  const { t, i18n } = useTranslation();
  const [compareMode, setCompareMode] = useState<'live' | 'ab'>('live');
  const [snapshotB, setSnapshotB] = useState<ParsedBenchmarkSnapshot | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | SnapshotEngineKind>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'changed' | 'regressed' | 'improved'>('all');
  const [includeDiffInMarkdown, setIncludeDiffInMarkdown] = useState(true);
  const [generatedAtIso] = useState(
    () => new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  );

  const fileAInputRef = useRef<HTMLInputElement | null>(null);
  const fileBInputRef = useRef<HTMLInputElement | null>(null);

  const currentLiveRows = useMemo(
    () => buildEnhancedSnapshotRowsFromProfiles(ocrProfiles, translatorProfiles),
    [ocrProfiles, translatorProfiles]
  );

  const parsedBaseline = useMemo<ParsedBenchmarkSnapshot | null>(() => {
    if (!baselineSnapshotJson) return null;
    return parseSnapshotJsonToEnhancedRows(baselineSnapshotJson, baselineSnapshotLabel);
  }, [baselineSnapshotJson, baselineSnapshotLabel]);

  const diffReport = useMemo<DetailedSnapshotDiffReport | null>(() => {
    if (!parsedBaseline) return null;
    if (compareMode === 'ab') {
      if (!snapshotB) return null;
      return computeDetailedSnapshotDiff(parsedBaseline.rows, snapshotB.rows, {
        baselineLabel: parsedBaseline.label,
        currentLabel: snapshotB.label,
      });
    }
    return computeDetailedSnapshotDiff(parsedBaseline.rows, currentLiveRows, {
      baselineLabel: parsedBaseline.label,
      currentLabel: t('benchmarks.snapshotDiff.currentLiveLabel', {
        defaultValue: 'Current Live Results',
      }),
    });
  }, [compareMode, currentLiveRows, parsedBaseline, snapshotB, t]);

  const filteredDeltas = useMemo(() => {
    if (!diffReport) return [];
    return diffReport.deltas.filter((row) => {
      if (kindFilter !== 'all' && row.kind !== kindFilter) return false;
      if (statusFilter === 'changed' && row.status === 'unchanged') return false;
      if (statusFilter === 'regressed' && row.status !== 'regressed' && row.status !== 'removed') {
        return false;
      }
      if (statusFilter === 'improved' && row.status !== 'improved' && row.status !== 'added') {
        return false;
      }
      return true;
    });
  }, [diffReport, kindFilter, statusFilter]);

  const markdownReport = useMemo(() => {
    const topOcrs = ocrProfiles
      .filter((e) => e.tested)
      .slice()
      .sort((a, b) => b.overallScore - a.overallScore)
      .slice(0, 5)
      .map((o) => {
        const cost = estimateEngineCost({
          engineId: o.id,
          kind: 'ocr',
          qualityScore: o.overallScore,
          category: o.category,
        });
        const ghostingRiskPct =
          typeof o.scores?.ghostingFree === 'number'
            ? Number(Math.max(0, Math.min(100, 100 - o.scores.ghostingFree)).toFixed(1))
            : null;
        return {
          name: o.name,
          overallScore: o.overallScore,
          warmP50Ms: o.warmP50Ms || o.avgLatencyMs,
          deviceBucket: o.deviceBucket || 'cpu',
          ghostingRiskPct,
          valueScore: cost.valueScore,
        };
      });

    const topTranslators = translatorProfiles
      .filter((e) => e.tested)
      .slice()
      .sort((a, b) => b.overallScore - a.overallScore)
      .slice(0, 5)
      .map((tr) => {
        const cost = estimateEngineCost({
          engineId: tr.id,
          kind: 'translator',
          qualityScore: tr.overallScore,
          category: tr.category,
        });
        return {
          name: tr.name,
          overallScore: tr.overallScore,
          warmP50Ms: tr.warmP50Ms || tr.avgLatencyMs,
          chrf: tr.scores.contextualQuality,
          usdPer1MChars: cost.usdPer1MChars,
          valueScore: cost.valueScore,
        };
      });

    const hardwareLabel = `${hardwareInfo.os.toUpperCase()} (${hardwareInfo.arch}) • CPU ${hardwareInfo.cpuCores ?? '?'}T`;

    return formatEnhancedMarkdownReport({
      schemaVersion: BENCHMARK_SCHEMA_VERSION,
      useCaseTitle,
      hardwareLabel,
      locale: i18n.language || 'en',
      generatedAtIso,
      topOcrs,
      topTranslators,
      e2eSummary: e2eSummary ?? null,
      audioSummary: audioSummary ?? null,
      diffReport: includeDiffInMarkdown ? diffReport : null,
    });
  }, [
    audioSummary,
    diffReport,
    e2eSummary,
    generatedAtIso,
    hardwareInfo,
    i18n.language,
    includeDiffInMarkdown,
    ocrProfiles,
    translatorProfiles,
    useCaseTitle,
  ]);

  const handleUploadFile = (target: 'a' | 'b', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseSnapshotJsonToEnhancedRows(text, file.name);
      if (!parsed || parsed.rows.length === 0) {
        soundEffects.playErrorTone();
        onShowToast?.(
          t('benchmarks.snapshotDiff.invalidJsonError', {
            defaultValue: 'Invalid benchmark snapshot JSON file.',
          }),
          'error'
        );
        return;
      }
      if (target === 'a') {
        onSetBaselineSnapshot(text, parsed.label || file.name);
      } else {
        setSnapshotB(parsed);
        soundEffects.playSuccessChime();
        onShowToast?.(
          t('benchmarks.snapshotDiff.loadedSnapshotBToast', {
            label: parsed.label || file.name,
            defaultValue: `Loaded comparison snapshot B: ${parsed.label || file.name}`,
          }),
          'success'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadPortableSnapshot = () => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const label = `Visiglot ${stamp}`;
    const json = serializeEnhancedSnapshotJson(currentLiveRows, label);
    downloadTextFile(json, `visiglot-benchmark-snapshot-${stamp}.json`, 'application/json');
    soundEffects.playSuccessChime();
    onShowToast?.(
      t('benchmarks.snapshotDiff.exportedSnapshotToast', {
        defaultValue: 'Downloaded benchmark snapshot JSON.',
      }),
      'success'
    );
  };

  const handleDownloadFullRawSnapshot = () => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const json = exportAllMeasuredBenchmarksJson();
    downloadTextFile(json, `visiglot-benchmarks-full-${stamp}.json`, 'application/json');
    soundEffects.playSuccessChime();
    onShowToast?.(
      t('benchmarks.snapshotDiff.exportedSnapshotToast', {
        defaultValue: 'Downloaded benchmark snapshot JSON.',
      }),
      'success'
    );
  };

  const handleDownloadMarkdown = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(markdownReport, `visiglot-benchmark-report-${stamp}.md`, 'text/markdown;charset=utf-8');
    soundEffects.playSuccessChime();
    onShowToast?.(
      t('benchmarks.snapshotDiff.downloadedMarkdownToast', {
        defaultValue: 'Downloaded Markdown benchmark report (.md).',
      }),
      'success'
    );
  };

  const statusBadge = (status: SnapshotDeltaStatus) => {
    switch (status) {
      case 'improved':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <TrendingUp size={11} />
            {t('benchmarks.snapshotDiff.statusImproved', { defaultValue: 'Improved' })}
          </span>
        );
      case 'regressed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">
            <TrendingDown size={11} />
            {t('benchmarks.snapshotDiff.statusRegressed', { defaultValue: 'Regressed' })}
          </span>
        );
      case 'added':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30">
            {t('benchmarks.snapshotDiff.statusAdded', { defaultValue: 'Added' })}
          </span>
        );
      case 'removed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
            {t('benchmarks.snapshotDiff.statusRemoved', { defaultValue: 'Removed' })}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--control-bg)] text-[var(--fg-dim)] border border-[var(--border)]">
            {t('benchmarks.snapshotDiff.statusUnchanged', { defaultValue: 'Unchanged' })}
          </span>
        );
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="1040px"
      maxHeight="88vh"
      icon={<GitCompareArrows size={18} className="text-[var(--accent)]" />}
      title={t('benchmarks.snapshotDiff.modalTitle', {
        defaultValue: 'Snapshot Diff & Markdown Report',
      })}
      subtitle={t('benchmarks.snapshotDiff.modalSubtitle', {
        defaultValue:
          'Compare Before vs After benchmark JSON snapshots (score, Warm P50, ghosting, cost) and export GitHub/Discord Markdown reports.',
      })}
      bodyClassName="overflow-y-auto"
    >
      <div className="space-y-4" data-testid="snapshot-diff-modal-body">
        {/* Hidden file inputs */}
        <input
          ref={fileAInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => handleUploadFile('a', e)}
        />
        <input
          ref={fileBInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => handleUploadFile('b', e)}
        />

        {/* Top Modal Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div
            role="tablist"
            aria-label={t('benchmarks.snapshotDiff.modalTitle', {
              defaultValue: 'Snapshot Diff & Markdown Report',
            })}
            className="inline-flex items-center gap-1 bg-[var(--control-bg)] p-1 rounded-lg border border-[var(--border)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'diff'}
              data-testid="snapshot-modal-tab-diff"
              onClick={() => onChangeTab('diff')}
              className={`px-3 py-1.5 rounded-md text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'diff'
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'bg-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
              }`}
            >
              <ArrowLeftRight size={13} />
              <span>
                {t('benchmarks.snapshotDiff.tabDiff', { defaultValue: 'Before vs After Diff' })}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'markdown'}
              data-testid="snapshot-modal-tab-markdown"
              onClick={() => onChangeTab('markdown')}
              className={`px-3 py-1.5 rounded-md text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'markdown'
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'bg-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
              }`}
            >
              <FileCode2 size={13} />
              <span>
                {t('benchmarks.snapshotDiff.tabMarkdown', { defaultValue: 'Markdown Report' })}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'trends'}
              data-testid="snapshot-modal-tab-trends"
              onClick={() => onChangeTab('trends')}
              className={`px-3 py-1.5 rounded-md text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                activeTab === 'trends'
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'bg-transparent text-[var(--fg-dim)] hover:text-[var(--fg)] hover:bg-[var(--panel-hover)]'
              }`}
            >
              <LineChart size={13} />
              <span>
                {t('benchmarks.trends.tabLabel', { defaultValue: 'History & Trends' })}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="snapshot-export-portable-btn"
              onClick={handleDownloadPortableSnapshot}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <FileJson size={13} className="text-[var(--accent)]" />
              <span>
                {t('benchmarks.snapshotDiff.exportSnapshotJson', {
                  defaultValue: 'Export Snapshot JSON',
                })}
              </span>
            </button>
            <button
              type="button"
              onClick={handleDownloadFullRawSnapshot}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg-dim)] hover:text-[var(--fg)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download size={13} />
              <span>
                {t('benchmarks.snapshotDiff.exportFullRawJson', {
                  defaultValue: 'Full Raw JSON',
                })}
              </span>
            </button>
          </div>
        </div>

        {/* TAB 1: BEFORE VS AFTER DIFF */}
        {activeTab === 'diff' && (
          <div className="space-y-4">
            {/* Compare Mode + Baseline Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="snapshot-mode-live-btn"
                  onClick={() => setCompareMode('live')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                    compareMode === 'live'
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--panel)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {t('benchmarks.snapshotDiff.modeBaselineVsLive', {
                    defaultValue: 'Baseline (A) vs Live',
                  })}
                </button>
                <button
                  type="button"
                  data-testid="snapshot-mode-ab-btn"
                  onClick={() => setCompareMode('ab')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                    compareMode === 'ab'
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--panel)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                  }`}
                >
                  {t('benchmarks.snapshotDiff.modeFileAvsB', {
                    defaultValue: 'JSON File A vs File B',
                  })}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="snapshot-capture-baseline-btn"
                  onClick={onCaptureCurrentBaseline}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-opacity"
                >
                  <Camera size={13} />
                  <span>
                    {t('benchmarks.snapshotDiff.captureCurrentAsBaseline', {
                      defaultValue: 'Capture Current as Baseline',
                    })}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="snapshot-upload-a-btn"
                  onClick={() => fileAInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Upload size={13} />
                  <span>
                    {t('benchmarks.snapshotDiff.loadJsonA', { defaultValue: 'Load JSON A' })}
                  </span>
                </button>
                {compareMode === 'ab' && (
                  <button
                    type="button"
                    data-testid="snapshot-upload-b-btn"
                    onClick={() => fileBInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Upload size={13} />
                    <span>
                      {t('benchmarks.snapshotDiff.loadJsonB', { defaultValue: 'Load JSON B' })}
                    </span>
                  </button>
                )}
                {(parsedBaseline || snapshotB) && (
                  <button
                    type="button"
                    data-testid="snapshot-clear-baseline-btn"
                    onClick={() => {
                      onClearBaselineSnapshot();
                      setSnapshotB(null);
                    }}
                    className="px-2 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-rose-500/15 border border-[var(--border)] hover:border-rose-500/40 text-[11px] font-semibold text-[var(--fg-dim)] hover:text-rose-400 flex items-center gap-1 cursor-pointer transition-colors"
                    title={t('benchmarks.snapshotDiff.clearBaseline', {
                      defaultValue: 'Clear baseline',
                    })}
                    aria-label={t('benchmarks.snapshotDiff.clearBaseline', {
                      defaultValue: 'Clear baseline',
                    })}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Active Comparison Banner */}
            {parsedBaseline && (
              <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--fg-dim)] px-1">
                <span className="font-mono px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                  A: {parsedBaseline.label} ({parsedBaseline.rows.filter((r) => r.tested).length})
                </span>
                <ArrowLeftRight size={13} className="text-[var(--accent)]" />
                <span className="font-mono px-2 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)]">
                  B:{' '}
                  {compareMode === 'ab'
                    ? snapshotB
                      ? `${snapshotB.label} (${snapshotB.rows.filter((r) => r.tested).length})`
                      : t('benchmarks.snapshotDiff.waitingForFileB', {
                          defaultValue: 'Select JSON File B...',
                        })
                    : `${t('benchmarks.snapshotDiff.currentLiveLabel', {
                        defaultValue: 'Current Live Results',
                      })} (${currentLiveRows.filter((r) => r.tested).length})`}
                </span>
              </div>
            )}

            {/* Empty State vs Diff Report */}
            {!diffReport ? (
              <EmptyState
                icon={<GitCompareArrows size={32} className="text-[var(--accent)]" />}
                title={
                  compareMode === 'ab' && parsedBaseline && !snapshotB
                    ? t('benchmarks.snapshotDiff.emptyNeedFileBTitle', {
                        defaultValue: 'Load Snapshot File B to compare',
                      })
                    : t('benchmarks.snapshotDiff.emptyTitle', {
                        defaultValue: 'No baseline snapshot selected yet',
                      })
                }
                description={
                  compareMode === 'ab' && parsedBaseline && !snapshotB
                    ? t('benchmarks.snapshotDiff.emptyNeedFileBDesc', {
                        defaultValue:
                          'Snapshot A is ready. Load a second exported JSON file (B) to inspect score, latency, ghosting, and cost deltas.',
                      })
                    : t('benchmarks.snapshotDiff.emptyDesc', {
                        defaultValue:
                          'Capture your current results as a baseline before tweaking settings or models, or upload a previously exported JSON snapshot.',
                      })
                }
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {compareMode === 'ab' && parsedBaseline && !snapshotB ? (
                      <button
                        type="button"
                        onClick={() => fileBInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-white text-[12px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload size={14} />
                        <span>
                          {t('benchmarks.snapshotDiff.loadJsonB', { defaultValue: 'Load JSON B' })}
                        </span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={onCaptureCurrentBaseline}
                          className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-white text-[12px] font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Camera size={14} />
                          <span>
                            {t('benchmarks.snapshotDiff.captureCurrentAsBaseline', {
                              defaultValue: 'Capture Current as Baseline',
                            })}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fileAInputRef.current?.click()}
                          className="px-3.5 py-2 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload size={14} />
                          <span>
                            {t('benchmarks.snapshotDiff.loadJsonA', {
                              defaultValue: 'Load JSON A',
                            })}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                }
              />
            ) : (
              <div className="space-y-3" data-testid="snapshot-diff-results">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3">
                    <div className="text-[10.5px] uppercase tracking-wider text-[var(--fg-dim)] font-semibold">
                      {t('benchmarks.snapshotDiff.kpiImproved', { defaultValue: 'Improved' })}
                    </div>
                    <div className="text-[20px] font-bold text-emerald-400 tabular-nums mt-0.5">
                      {diffReport.improvedCount}
                      {diffReport.addedCount > 0 && (
                        <span className="text-[11px] font-mono text-sky-400 ml-1.5">
                          +{diffReport.addedCount}{' '}
                          {t('benchmarks.snapshotDiff.statusAdded', { defaultValue: 'Added' })}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3">
                    <div className="text-[10.5px] uppercase tracking-wider text-[var(--fg-dim)] font-semibold">
                      {t('benchmarks.snapshotDiff.kpiRegressed', { defaultValue: 'Regressed' })}
                    </div>
                    <div className="text-[20px] font-bold text-rose-400 tabular-nums mt-0.5">
                      {diffReport.regressedCount}
                      {diffReport.removedCount > 0 && (
                        <span className="text-[11px] font-mono text-amber-400 ml-1.5">
                          -{diffReport.removedCount}{' '}
                          {t('benchmarks.snapshotDiff.statusRemoved', { defaultValue: 'Removed' })}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3">
                    <div className="text-[10.5px] uppercase tracking-wider text-[var(--fg-dim)] font-semibold">
                      {t('benchmarks.snapshotDiff.kpiAvgScoreDelta', {
                        defaultValue: 'Avg Δ Score',
                      })}
                    </div>
                    <div
                      className={`text-[20px] font-bold font-mono tabular-nums mt-0.5 ${
                        diffReport.avgScoreDelta > 0
                          ? 'text-emerald-400'
                          : diffReport.avgScoreDelta < 0
                            ? 'text-rose-400'
                            : 'text-[var(--fg-heading)]'
                      }`}
                    >
                      {formatSignedNumber(diffReport.avgScoreDelta)}
                    </div>
                  </div>
                  <div className="bg-[var(--control-bg)]/60 border border-[var(--border)] rounded-xl p-3">
                    <div className="text-[10.5px] uppercase tracking-wider text-[var(--fg-dim)] font-semibold">
                      {t('benchmarks.snapshotDiff.kpiAvgP50Delta', {
                        defaultValue: 'Avg Δ Warm P50',
                      })}
                    </div>
                    <div
                      className={`text-[20px] font-bold font-mono tabular-nums mt-0.5 ${
                        diffReport.avgP50DeltaMs < 0
                          ? 'text-emerald-400'
                          : diffReport.avgP50DeltaMs > 0
                            ? 'text-rose-400'
                            : 'text-[var(--fg-heading)]'
                      }`}
                    >
                      {formatSignedNumber(diffReport.avgP50DeltaMs, ' ms')}
                    </div>
                  </div>
                </div>

                {/* Filters */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(['all', 'ocr', 'translator'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setKindFilter(k)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors ${
                          kindFilter === k
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                            : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {k === 'all'
                          ? t('benchmarks.snapshotDiff.filterAll', { defaultValue: 'All' })
                          : k === 'ocr'
                            ? 'OCR'
                            : t('benchmarks.snapshotDiff.filterTranslators', {
                                defaultValue: 'Translators',
                              })}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    {(['all', 'changed', 'regressed', 'improved'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors ${
                          statusFilter === st
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]'
                            : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {st === 'all'
                          ? t('benchmarks.snapshotDiff.filterAll', { defaultValue: 'All' })
                          : st === 'changed'
                            ? t('benchmarks.snapshotDiff.filterChangedOnly', {
                                defaultValue: 'Changed only',
                              })
                            : st === 'regressed'
                              ? t('benchmarks.snapshotDiff.statusRegressed', {
                                  defaultValue: 'Regressed',
                                })
                              : t('benchmarks.snapshotDiff.statusImproved', {
                                  defaultValue: 'Improved',
                                })}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Delta Table */}
                <div className="border border-[var(--border)] rounded-xl overflow-x-auto max-h-[360px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead className="sticky top-0 bg-[var(--panel)] border-b border-[var(--border)] text-[10.5px] uppercase tracking-wider text-[var(--fg-dim)]">
                      <tr>
                        <th className="py-2 px-3">
                          {t('benchmarks.snapshotDiff.colEngine', { defaultValue: 'Engine' })}
                        </th>
                        <th className="py-2 px-3">
                          {t('benchmarks.snapshotDiff.colStatus', { defaultValue: 'Status' })}
                        </th>
                        <th className="py-2 px-3 text-right">
                          {t('benchmarks.snapshotDiff.colScore', { defaultValue: 'Score (Δ)' })}
                        </th>
                        <th className="py-2 px-3 text-right">
                          {t('benchmarks.snapshotDiff.colWarmP50', {
                            defaultValue: 'Warm P50 (Δ)',
                          })}
                        </th>
                        <th className="py-2 px-3 text-right">
                          {t('benchmarks.snapshotDiff.colGhosting', {
                            defaultValue: 'Ghosting (Δ)',
                          })}
                        </th>
                        <th className="py-2 px-3 text-right">
                          {t('benchmarks.snapshotDiff.colValue', { defaultValue: 'Value (Δ)' })}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]/60">
                      {filteredDeltas.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-6 text-center text-[12px] text-[var(--fg-dim)]"
                          >
                            {t('benchmarks.snapshotDiff.noMatchingRows', {
                              defaultValue: 'No engines match the active filter.',
                            })}
                          </td>
                        </tr>
                      ) : (
                        filteredDeltas.map((row) => (
                          <tr
                            key={`${row.kind}:${row.id}`}
                            className="hover:bg-[var(--panel-hover)]/50 transition-colors"
                          >
                            <td className="py-2 px-3 font-medium text-[var(--fg-heading)]">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-[9.5px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                                    row.kind === 'ocr'
                                      ? 'bg-sky-500/10 text-sky-400 border-sky-500/30'
                                      : 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                                  }`}
                                >
                                  {row.kind === 'ocr' ? 'OCR' : 'MT'}
                                </span>
                                <span className="truncate max-w-[200px]">{row.name}</span>
                              </div>
                            </td>
                            <td className="py-2 px-3">{statusBadge(row.status)}</td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              <span className="text-[var(--fg-dim)] text-[11px]">
                                {row.baselineScore} → {row.currentScore}
                              </span>{' '}
                              <span
                                className={`font-bold ${
                                  row.deltaScore > 0
                                    ? 'text-emerald-400'
                                    : row.deltaScore < 0
                                      ? 'text-rose-400'
                                      : 'text-[var(--fg-dim)]'
                                }`}
                              >
                                ({formatSignedNumber(row.deltaScore)})
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              <span className="text-[var(--fg-dim)] text-[11px]">
                                {row.baselineWarmP50Ms} → {row.currentWarmP50Ms} ms
                              </span>{' '}
                              <span
                                className={`font-bold ${
                                  row.deltaWarmP50Ms < 0
                                    ? 'text-emerald-400'
                                    : row.deltaWarmP50Ms > 0
                                      ? 'text-rose-400'
                                      : 'text-[var(--fg-dim)]'
                                }`}
                              >
                                ({formatSignedNumber(row.deltaWarmP50Ms, ' ms')})
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              {row.deltaGhostingPct !== null ? (
                                <span
                                  className={`font-bold ${
                                    row.deltaGhostingPct < 0
                                      ? 'text-emerald-400'
                                      : row.deltaGhostingPct > 0
                                        ? 'text-rose-400'
                                        : 'text-[var(--fg-dim)]'
                                  }`}
                                >
                                  {formatSignedNumber(row.deltaGhostingPct, '%')}
                                </span>
                              ) : (
                                <span className="text-[var(--fg-dim)]">—</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              <span className="text-[var(--fg)]">{row.currentValueScore}</span>
                              {row.deltaValueScore !== 0 && (
                                <span
                                  className={`ml-1 text-[11px] font-bold ${
                                    row.deltaValueScore > 0 ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  ({formatSignedNumber(row.deltaValueScore)})
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MARKDOWN REPORT */}
        {activeTab === 'markdown' && (
          <div className="space-y-3" data-testid="snapshot-markdown-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-[12px] text-[var(--fg)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeDiffInMarkdown}
                  onChange={(e) => setIncludeDiffInMarkdown(e.target.checked)}
                  disabled={!diffReport}
                  className="accent-[var(--accent)]"
                />
                <span>
                  {t('benchmarks.snapshotDiff.includeDiffInMarkdown', {
                    defaultValue: 'Include Before vs After diff table in report',
                  })}
                </span>
                {!diffReport && (
                  <span className="text-[11px] text-[var(--fg-dim)]">
                    (
                    {t('benchmarks.snapshotDiff.noBaselineHint', {
                      defaultValue: 'capture or load a baseline first',
                    })}
                    )
                  </span>
                )}
              </label>

              <div className="flex items-center gap-2">
                <CopyButton
                  text={markdownReport}
                  label={t('benchmarks.snapshotDiff.copyMarkdown', {
                    defaultValue: 'Copy Markdown',
                  })}
                  copiedLabel={t('common.copied', { defaultValue: 'Copied!' })}
                  className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[12px] font-semibold text-[var(--fg)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                />
                <button
                  type="button"
                  data-testid="snapshot-download-md-btn"
                  onClick={handleDownloadMarkdown}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:opacity-90 text-white text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-opacity"
                >
                  <Download size={13} />
                  <span>
                    {t('benchmarks.snapshotDiff.downloadMarkdown', {
                      defaultValue: 'Download .md',
                    })}
                  </span>
                </button>
              </div>
            </div>

            <pre
              data-testid="snapshot-markdown-preview"
              className="w-full max-h-[420px] overflow-auto bg-[var(--control-bg)] border border-[var(--border)] rounded-xl p-4 text-[11.5px] leading-relaxed font-mono text-[var(--fg)] whitespace-pre-wrap select-all"
            >
              {markdownReport}
            </pre>
          </div>
        )}

        {/* TAB 3: HISTORY & TRENDS */}
        {activeTab === 'trends' && (
          <BenchmarkTrendsPanel
            currentLiveRows={currentLiveRows}
            schemaVersion={BENCHMARK_SCHEMA_VERSION}
            hardwareLabel={`${hardwareInfo.os.toUpperCase()} (${hardwareInfo.arch}) • CPU ${hardwareInfo.cpuCores ?? '?'}T`}
            onUseRunAsBaseline={(json, label) => {
              onSetBaselineSnapshot(json, label);
              onChangeTab('diff');
            }}
            onShowToast={onShowToast}
          />
        )}
      </div>
    </Modal>
  );
};
