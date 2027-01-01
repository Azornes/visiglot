import React from 'react';
import {
  AlertCircle,
  Bug,
  Clock,
  Copy,
  Hourglass,
  KeyRound,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { writeTextToClipboard } from '../../shared-ui';
import {
  classifyBenchmarkError,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type OcrEngineBenchmarkProfile,
  type TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';
import { EngineIcon } from '../common/EngineIcons';
import { BenchmarkTestButton } from './BenchmarkTestButton';

export interface PendingStatusBadgeProps {
  engine: {
    failedOnUserPc?: boolean;
    pendingReason?: string | null;
  };
}

export const PendingStatusBadge: React.FC<PendingStatusBadgeProps> = ({ engine }) => {
  const { t } = useTranslation();
  const classification = classifyBenchmarkError(engine.pendingReason, engine.failedOnUserPc);
  const localizedBadge = t(`benchmarks.errorCat.${classification.category}.badge`, {
    defaultValue: classification.badgeLabel,
  });
  const localizedHint = t(`benchmarks.errorCat.${classification.category}.hint`, {
    defaultValue: classification.shortHint,
  });
  if (!engine.failedOnUserPc && classification.category === 'pending') {
    const rawReason = (engine.pendingReason || '').trim();
    const isRedundant = /^oczekuje na przetestowanie/i.test(rawReason);
    return (
      <div
        className="flex items-center gap-2 text-[11px] text-amber-300 bg-amber-500/8 border border-amber-500/20 rounded-lg px-2.5 py-1 max-w-full"
        title={rawReason || localizedHint}
      >
        <Clock size={12} className="shrink-0 text-amber-400" />
        <span className="font-medium truncate">
          {!rawReason || isRedundant
            ? localizedHint
            : rawReason}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-1.5 text-[11px] rounded-lg px-2.5 py-1 max-w-full ${
        classification.category === 'missing_config'
          ? 'bg-[var(--control-bg)]/55 border border-[var(--border)] text-[var(--fg-dim)]'
          : `${classification.bgClass} border ${classification.borderClass} ${classification.colorClass}`
      }`}
      title={engine.pendingReason || localizedHint}
    >
      {classification.iconName === 'key' && <KeyRound size={12} className="shrink-0 text-amber-300/80" />}
      {classification.iconName === 'shield' && <ShieldAlert size={12} className="shrink-0" />}
      {classification.iconName === 'hourglass' && <Hourglass size={12} className="shrink-0" />}
      {classification.iconName === 'bug' && <Bug size={12} className="shrink-0" />}
      {classification.iconName === 'alert' && <AlertCircle size={12} className="shrink-0" />}
      {classification.iconName === 'clock' && <Clock size={12} className="shrink-0" />}
      <span className="font-semibold shrink-0">{localizedBadge}:</span>
      <span className="text-[var(--fg)] truncate font-normal">{localizedHint}</span>
    </div>
  );
};

export interface PendingFilterBarProps {
  activeFilter: 'all' | BenchmarkErrorCategory;
  onSelectFilter: (cat: 'all' | BenchmarkErrorCategory) => void;
  searchVal: string;
  onSearchChange: (val: string) => void;
  counts: Record<string, number>;
  totalCount: number;
}

export const PendingFilterBar: React.FC<PendingFilterBarProps> = ({
  activeFilter,
  onSelectFilter,
  searchVal,
  onSearchChange,
  counts,
  totalCount,
}) => {
  const { t } = useTranslation();

  const filterChips: Array<{
    id: 'all' | BenchmarkErrorCategory;
    label: string;
    icon: React.ReactNode;
    activeClass: string;
  }> = [
    {
      id: 'all',
      label: t('benchmarks.filterAll', { defaultValue: 'All' }),
      icon: null,
      activeClass: 'bg-[var(--accent)] text-white border-[var(--accent)]',
    },
    {
      id: 'missing_config',
      label: t('benchmarks.filterConfig', { defaultValue: 'Requires config / key' }),
      icon: <KeyRound size={11} />,
      activeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
    },
    {
      id: 'cloudflare_captcha',
      label: t('benchmarks.filterCloudflare', { defaultValue: 'Cloudflare / CAPTCHA' }),
      icon: <ShieldAlert size={11} />,
      activeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/50',
    },
    {
      id: 'rate_limit',
      label: t('benchmarks.filterRateLimit', { defaultValue: 'Rate limit (429)' }),
      icon: <Hourglass size={11} />,
      activeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/50',
    },
    {
      id: 'script_bug',
      label: t('benchmarks.filterScriptBug', { defaultValue: 'Script bug (Needs fix)' }),
      icon: <Bug size={11} />,
      activeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
    },
    {
      id: 'runtime_error',
      label: t('benchmarks.filterRuntime', { defaultValue: 'Runtime error' }),
      icon: <AlertCircle size={11} />,
      activeClass: 'bg-red-500/20 text-red-300 border-red-500/50',
    },
    {
      id: 'pending',
      label: t('benchmarks.filterPending', { defaultValue: 'Pending test' }),
      icon: <Clock size={11} />,
      activeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/50',
    },
  ];

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {filterChips
          .filter((chip) => chip.id === 'all' || (counts[chip.id] || 0) > 0)
          .map((chip) => {
            const isActive = activeFilter === chip.id;
            const count = chip.id === 'all' ? totalCount : counts[chip.id] || 0;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => onSelectFilter(chip.id)}
                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold border flex items-center gap-1 transition-all cursor-pointer ${
                  isActive
                    ? chip.activeClass
                    : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {chip.icon}
                <span>{chip.label}</span>
                <span
                  className={`px-1 py-0.2 rounded-full font-mono text-[9px] ${
                    isActive ? 'bg-black/30 text-white' : 'bg-[var(--panel)] text-[var(--fg-dim)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
      </div>

      <div className="relative shrink-0 w-full sm:w-64">
        <Search
          size={12}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
        />
        <input
          type="text"
          value={searchVal}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t('benchmarks.filterErrorsPlaceholder', {
            defaultValue: 'Filter errors or engine name...',
          })}
          aria-label={t('benchmarks.filterEnginesAria', { defaultValue: 'Filter engine list' })}
          className="w-full pl-7 pr-2.5 py-1 rounded-lg bg-[var(--control-bg)] border border-[var(--border)] text-[11px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent)]"
        />
      </div>
    </div>
  );
};

export interface PendingEngineCardProps {
  engine: OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile;
  classification: BenchmarkErrorClassification;
  onTest: () => void;
  testBtnLabel: string;
  testingEngineId: string | null;
  isStopping: boolean;
  isBatchRunning: boolean;
  onStopTest: () => void;
  onNavigateSettings?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const PendingEngineCard: React.FC<PendingEngineCardProps> = ({
  engine,
  classification,
  onTest,
  testBtnLabel,
  testingEngineId,
  isStopping,
  isBatchRunning,
  onStopTest,
  onNavigateSettings,
  onShowToast,
}) => {
  const { t } = useTranslation();
  const localizedBadge = t(`benchmarks.errorCat.${classification.category}.badge`, {
    defaultValue: classification.badgeLabel,
  });
  const localizedHint = t(`benchmarks.errorCat.${classification.category}.hint`, {
    defaultValue: classification.shortHint,
  });
  const localizedAction = t(`benchmarks.errorCat.${classification.category}.action`, {
    defaultValue: classification.actionHint,
  });

  return (
    <div
      className={`h-full p-3 rounded-xl border flex flex-col gap-2 transition-all ${
        engine.failedOnUserPc
          ? `${classification.bgClass} ${classification.borderClass}`
          : 'bg-[var(--control-bg)]/40 border-dashed border-[var(--border)]'
      }`}
    >
      {/* Row 1: Icon + Engine Name + Action Buttons */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-[var(--panel)]/80 border border-[var(--border)]/70 flex items-center justify-center shrink-0">
            <EngineIcon id={engine.id} size={14} />
          </div>
          <span
            className="text-[12px] font-bold text-[var(--fg-heading)] truncate"
            title={t(`benchmarks.ocrName.${engine.id.replace(/:/g, '_')}`, {
              defaultValue: engine.name,
            })}
          >
            {t(`benchmarks.ocrName.${engine.id.replace(/:/g, '_')}`, {
              defaultValue: engine.name,
            })}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {classification.category === 'missing_config' && onNavigateSettings && (
            <button
              type="button"
              onClick={onNavigateSettings}
              className="px-2 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-amber-500/40 text-amber-300 text-[9.5px] font-bold transition-colors cursor-pointer"
              title={t('benchmarks.goToSettingsTooltip', {
                defaultValue: 'Go to Settings to configure API key or path',
              })}
            >
              {t('benchmarks.goToSettings', { defaultValue: 'Settings' })}
            </button>
          )}
          <BenchmarkTestButton
            engineId={engine.id}
            testingEngineId={testingEngineId}
            isStopping={isStopping}
            isBatchRunning={isBatchRunning}
            testActionLabel={testBtnLabel}
            onTest={onTest}
            onStopTest={onStopTest}
            size="sm"
            className="shrink-0"
            data-testid={`test-pending-${engine.id}`}
          />
        </div>
      </div>

      {/* Row 2: Consistent Status Badge + Short Hint */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span
          className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 shrink-0 ${classification.badgeClass}`}
          title={classification.label}
        >
          {classification.iconName === 'key' && <KeyRound size={10} />}
          {classification.iconName === 'shield' && <ShieldAlert size={10} />}
          {classification.iconName === 'hourglass' && <Hourglass size={10} />}
          {classification.iconName === 'bug' && <Bug size={10} />}
          {classification.iconName === 'alert' && <AlertCircle size={10} />}
          {classification.iconName === 'clock' && <Clock size={10} />}
          <span>{localizedBadge}</span>
        </span>
        <span className="text-[10px] text-[var(--fg-dim)] leading-tight">
          {localizedHint}
        </span>
      </div>

      {/* Row 3: Diagnosis or Pending Note anchored cleanly at the bottom */}
      {engine.failedOnUserPc && (
        <div className="mt-auto text-[10.5px] text-[var(--fg)] bg-[var(--panel)]/70 border border-[var(--border)]/60 rounded-lg p-2 flex flex-col gap-1">
          <div className="flex items-start gap-1.5">
            <span className="font-bold text-[var(--fg-heading)] shrink-0">
              {t('benchmarks.diagnosis', { defaultValue: 'Diagnosis:' })}
            </span>
            <span className="leading-snug text-[var(--fg)]">{localizedAction}</span>
          </div>
          {engine.pendingReason && (
            <div className="mt-0.5 pt-1 border-t border-[var(--border)]/40 flex items-center justify-between gap-2">
              <span
                className="text-[9px] font-mono text-[var(--fg-dim)] truncate select-text"
                title={engine.pendingReason}
              >
                {engine.pendingReason}
              </span>
              <button
                type="button"
                onClick={() => {
                  void writeTextToClipboard(engine.pendingReason || '');
                  onShowToast?.(
                    t('benchmarks.errorCopied', { defaultValue: 'Error details copied to clipboard' }),
                    'info'
                  );
                }}
                className="text-[9px] text-[var(--fg-dim)] hover:text-[var(--fg)] shrink-0 px-1 py-0.5 rounded bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] cursor-pointer"
                title={t('benchmarks.copyError', { defaultValue: 'Copy error' })}
              >
                <Copy size={10} />
              </button>
            </div>
          )}
        </div>
      )}

      {!engine.failedOnUserPc && engine.pendingReason && (
        <p
          className="text-[10px] text-[var(--fg-dim)] leading-snug line-clamp-2"
          title={engine.pendingReason}
        >
          {engine.pendingReason}
        </p>
      )}
    </div>
  );
};
