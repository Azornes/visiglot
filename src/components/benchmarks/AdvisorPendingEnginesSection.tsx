import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, FlaskConical, Globe } from 'lucide-react';
import { useTranslation } from '../../i18n';
import {
  groupPendingEnginesByAction,
  PENDING_ACTION_BUCKET_META,
  type BenchmarkErrorCategory,
  type BenchmarkErrorClassification,
  type OcrEngineBenchmarkProfile,
  type PendingActionBucketId,
  type TranslatorEngineBenchmarkProfile,
} from '../../services/benchmarkEngine';

export interface AdvisorPendingEnginesSectionProps {
  ocrPending: OcrEngineBenchmarkProfile[];
  translatorPending: TranslatorEngineBenchmarkProfile[];
  hasNoTestedPair: boolean;
  ocrPendingFilter: 'all' | BenchmarkErrorCategory;
  setOcrPendingFilter: (cat: 'all' | BenchmarkErrorCategory) => void;
  ocrSearchQuery: string;
  setOcrSearchQuery: (q: string) => void;
  ocrCategoryCounts: Record<string, number>;
  filteredOcrPending: Array<{
    engine: OcrEngineBenchmarkProfile;
    classification: BenchmarkErrorClassification;
  }>;
  translatorPendingFilter: 'all' | BenchmarkErrorCategory;
  setTranslatorPendingFilter: (cat: 'all' | BenchmarkErrorCategory) => void;
  translatorSearchQuery: string;
  setTranslatorSearchQuery: (q: string) => void;
  translatorCategoryCounts: Record<string, number>;
  filteredTranslatorPending: Array<{
    engine: TranslatorEngineBenchmarkProfile;
    classification: BenchmarkErrorClassification;
  }>;
  renderPendingFilterBar: (
    activeFilter: 'all' | BenchmarkErrorCategory,
    onSelectFilter: (cat: 'all' | BenchmarkErrorCategory) => void,
    searchVal: string,
    onSearchChange: (val: string) => void,
    counts: Record<string, number>,
    totalCount: number
  ) => React.ReactNode;
  renderPendingEngineCard: (
    engine: OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
    classification: BenchmarkErrorClassification,
    onTest: () => void,
    testBtnLabel: string
  ) => React.ReactNode;
  onTestSingleOcr: (engineId: string) => Promise<boolean>;
  onTestSingleTranslator: (engineId: string, silentToast?: boolean) => Promise<boolean>;
  onNavigateSettings?: () => void;
}

interface PendingEnginesGroupProps<
  T extends OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
> {
  title: string;
  icon: React.ReactNode;
  items: T[];
  filteredItems: Array<{ engine: T; classification: BenchmarkErrorClassification }>;
  pendingFilter: 'all' | BenchmarkErrorCategory;
  setPendingFilter: (cat: 'all' | BenchmarkErrorCategory) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  categoryCounts: Record<string, number>;
  emptyFilterLabel: string;
  showAllLabel: string;
  testBtnLabel: string;
  className?: string;
  renderPendingFilterBar: AdvisorPendingEnginesSectionProps['renderPendingFilterBar'];
  renderPendingEngineCard: AdvisorPendingEnginesSectionProps['renderPendingEngineCard'];
  onTestSingle: (engineId: string) => void;
}

function PendingEnginesGroup<
  T extends OcrEngineBenchmarkProfile | TranslatorEngineBenchmarkProfile,
>({
  title,
  icon,
  items,
  filteredItems,
  pendingFilter,
  setPendingFilter,
  searchQuery,
  setSearchQuery,
  categoryCounts,
  emptyFilterLabel,
  showAllLabel,
  testBtnLabel,
  className = '',
  renderPendingFilterBar,
  renderPendingEngineCard,
  onTestSingle,
}: PendingEnginesGroupProps<T>) {
  if (items.length === 0) return null;

  return (
    <div className={`flex flex-col gap-2.5 ${className}`.trim()}>
      <div className="flex items-center gap-2">
        {icon}
        <h3 className="text-[12px] font-bold text-amber-400 uppercase tracking-wide">
          {title} ({items.length})
        </h3>
      </div>

      {renderPendingFilterBar(
        pendingFilter,
        setPendingFilter,
        searchQuery,
        setSearchQuery,
        categoryCounts,
        items.length
      )}

      {filteredItems.length === 0 ? (
        <div className="p-4 rounded-xl bg-[var(--control-bg)]/30 border border-dashed border-[var(--border)] text-center flex flex-col items-center gap-1.5">
          <span className="text-[11px] text-[var(--fg-dim)]">{emptyFilterLabel}</span>
          <button
            type="button"
            onClick={() => {
              setPendingFilter('all');
              setSearchQuery('');
            }}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[10.5px] font-bold cursor-pointer"
          >
            {showAllLabel}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {filteredItems.map(({ engine, classification }) =>
            renderPendingEngineCard(
              engine,
              classification,
              () => onTestSingle(engine.id),
              testBtnLabel
            )
          )}
        </div>
      )}
    </div>
  );
}

export const AdvisorPendingEnginesSection: React.FC<AdvisorPendingEnginesSectionProps> = ({
  ocrPending,
  translatorPending,
  hasNoTestedPair,
  ocrPendingFilter,
  setOcrPendingFilter,
  ocrSearchQuery,
  setOcrSearchQuery,
  ocrCategoryCounts,
  filteredOcrPending,
  translatorPendingFilter,
  setTranslatorPendingFilter,
  translatorSearchQuery,
  setTranslatorSearchQuery,
  translatorCategoryCounts,
  filteredTranslatorPending,
  renderPendingFilterBar,
  renderPendingEngineCard,
  onTestSingleOcr,
  onTestSingleTranslator,
  onNavigateSettings,
}) => {
  const { t } = useTranslation();
  const [showPendingSection, setShowPendingSection] = useState(false);
  const [pendingViewMode, setPendingViewMode] = useState<'buckets' | 'filter'>('buckets');

  const totalPendingCount = ocrPending.length + translatorPending.length;
  const shouldShowPendingContent = showPendingSection || hasNoTestedPair;

  const pendingActionBuckets = useMemo(() => {
    const ocrGrouped = groupPendingEnginesByAction(ocrPending);
    const transGrouped = groupPendingEnginesByAction(translatorPending);
    const merge = (
      id: PendingActionBucketId
    ): Array<
      | { kind: 'ocr'; engine: OcrEngineBenchmarkProfile }
      | { kind: 'translator'; engine: TranslatorEngineBenchmarkProfile }
    > => [
      ...ocrGrouped[id].map((engine) => ({ kind: 'ocr' as const, engine })),
      ...transGrouped[id].map((engine) => ({ kind: 'translator' as const, engine })),
    ];
    return {
      needs_user_config: merge('needs_user_config'),
      needs_web_session: merge('needs_web_session'),
      upstream_blocked: merge('upstream_blocked'),
    };
  }, [ocrPending, translatorPending]);

  if (totalPendingCount === 0) return null;

  return (
    <div
      data-testid="pending-engines-section"
      className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FlaskConical size={15} className="text-amber-400 shrink-0" />
          <span className="text-[12.5px] font-bold text-[var(--fg-heading)]">
            {t('benchmarks.pendingSectionTitle', {
              defaultValue: 'Engines pending testing or requiring configuration ({{count}})',
              count: totalPendingCount,
            })}
          </span>
          <span className="text-[11px] font-mono text-[var(--fg-dim)] tabular-nums">
            ({ocrPending.length} OCR • {translatorPending.length}{' '}
            {t('benchmarks.translatorsGroup', { defaultValue: 'Translators' })})
          </span>
        </div>

        <div className="flex items-center gap-2">
          {shouldShowPendingContent && (
            <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[10.5px]">
              <button
                type="button"
                data-testid="pending-mode-buckets"
                onClick={() => setPendingViewMode('buckets')}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer transition-colors ${
                  pendingViewMode === 'buckets'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t('benchmarks.advisor.pendingBucketsMode', {
                  defaultValue: '3 action groups',
                })}
              </button>
              <button
                type="button"
                data-testid="pending-mode-filter"
                onClick={() => setPendingViewMode('filter')}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer transition-colors ${
                  pendingViewMode === 'filter'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
                }`}
              >
                {t('benchmarks.advisor.pendingSplitMode', {
                  defaultValue: 'OCR / Translators split',
                })}
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="toggle-pending-section-btn"
            onClick={() => setShowPendingSection((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[11px] font-semibold text-[var(--fg)] flex items-center gap-1 cursor-pointer"
          >
            <span>
              {shouldShowPendingContent
                ? t('benchmarks.hideList', { defaultValue: 'Collapse list' })
                : t('benchmarks.showList', { defaultValue: 'Expand list' })}
            </span>
            {shouldShowPendingContent ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      {shouldShowPendingContent && pendingViewMode === 'buckets' && (
        <div
          data-testid="pending-action-buckets"
          className="flex flex-col gap-4 pt-2 border-t border-[var(--border)]"
        >
          {(
            ['needs_user_config', 'needs_web_session', 'upstream_blocked'] as PendingActionBucketId[]
          )
            .filter((bucketId) => pendingActionBuckets[bucketId].length > 0)
            .map((bucketId) => {
            const items = pendingActionBuckets[bucketId];
            const meta = PENDING_ACTION_BUCKET_META[bucketId];
            return (
              <div
                key={bucketId}
                data-testid={`pending-bucket-${bucketId}`}
                className="flex flex-col gap-2.5 pt-2 first:pt-0 border-t border-[var(--border)]/50 first:border-t-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border ${
                          bucketId === 'needs_user_config'
                            ? 'bg-amber-500/12 text-amber-300 border-amber-500/30'
                            : bucketId === 'needs_web_session'
                              ? 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
                              : 'bg-rose-500/12 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {t('benchmarks.advisor.enginesCountBadge', {
                          count: items.length,
                          defaultValue: '{{count}} engines',
                        })}
                      </span>
                      <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                        {t(`benchmarks.advisor.bucket.${bucketId}.title`, {
                          defaultValue: meta.title,
                        })}
                      </h4>
                    </div>
                    <span className="text-[11px] text-[var(--fg-dim)]">
                      {t(`benchmarks.advisor.bucket.${bucketId}.subtitle`, {
                        defaultValue: meta.subtitle,
                      })}
                    </span>
                  </div>
                  {bucketId === 'needs_user_config' && onNavigateSettings && (
                    <button
                      type="button"
                      data-testid="bucket-open-settings-btn"
                      onClick={onNavigateSettings}
                      className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[10.5px] font-semibold cursor-pointer transition-colors"
                    >
                      {t('benchmarks.advisor.openSettingsKeysModels', {
                        defaultValue: 'Open Settings (keys / models)',
                      })}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {items.map(({ kind, engine }) => {
                    const actionHintText = t(`benchmarks.advisor.bucket.${bucketId}.actionHint`, {
                      defaultValue: meta.actionHint,
                    });
                    const classification = engine.errorClassification || {
                      category: 'pending' as const,
                      label: actionHintText,
                      badgeLabel:
                        kind === 'ocr'
                          ? 'OCR'
                          : t('benchmarks.translatorLabel', { defaultValue: 'Translator' }),
                      shortHint: actionHintText,
                      description: engine.pendingReason || meta.subtitle,
                      actionHint: actionHintText,
                      colorClass: 'text-[var(--fg-dim)]',
                      borderClass: 'border-[var(--border)]',
                      bgClass: 'bg-[var(--control-bg)]/40',
                      badgeClass: 'bg-[var(--panel)] text-[var(--fg-dim)]',
                      iconName: 'clock' as const,
                    };
                    return (
                      <React.Fragment key={`${kind}-${engine.id}`}>
                        {renderPendingEngineCard(
                          engine,
                          classification,
                          () =>
                            kind === 'ocr'
                              ? onTestSingleOcr(engine.id)
                              : onTestSingleTranslator(engine.id),
                          kind === 'ocr'
                            ? t('benchmarks.advisor.testOcrBtn', { defaultValue: 'Test OCR' })
                            : t('benchmarks.advisor.testTranslatorBtn', {
                                defaultValue: 'Test Translator',
                              })
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {shouldShowPendingContent && pendingViewMode === 'filter' && (
        <div className="flex flex-col gap-5 pt-2 border-t border-[var(--border)]">
          <PendingEnginesGroup
            title={t('benchmarks.ocrEnginesGroup', { defaultValue: 'OCR Engines' })}
            icon={<Eye size={14} className="text-amber-400" />}
            items={ocrPending}
            filteredItems={filteredOcrPending}
            pendingFilter={ocrPendingFilter}
            setPendingFilter={setOcrPendingFilter}
            searchQuery={ocrSearchQuery}
            setSearchQuery={setOcrSearchQuery}
            categoryCounts={ocrCategoryCounts}
            emptyFilterLabel={t('benchmarks.advisor.noOcrInFilter', {
              defaultValue: 'No OCR engines in the selected filter category.',
            })}
            showAllLabel={t('benchmarks.advisor.showAllCount', {
              count: ocrPending.length,
              defaultValue: 'Show all ({{count}})',
            })}
            testBtnLabel={t('benchmarks.testOnPc', { defaultValue: 'Test on PC' })}
            renderPendingFilterBar={renderPendingFilterBar}
            renderPendingEngineCard={renderPendingEngineCard}
            onTestSingle={(id) => void onTestSingleOcr(id)}
          />

          <PendingEnginesGroup
            title={t('benchmarks.advisor.translatorEnginesGroup', {
              defaultValue: 'Translator Engines',
            })}
            icon={<Globe size={14} className="text-amber-400" />}
            items={translatorPending}
            filteredItems={filteredTranslatorPending}
            pendingFilter={translatorPendingFilter}
            setPendingFilter={setTranslatorPendingFilter}
            searchQuery={translatorSearchQuery}
            setSearchQuery={setTranslatorSearchQuery}
            categoryCounts={translatorCategoryCounts}
            emptyFilterLabel={t('benchmarks.advisor.noTranslatorsInFilter', {
              defaultValue: 'No translator engines in the selected filter category.',
            })}
            showAllLabel={t('benchmarks.advisor.showAllCount', {
              count: translatorPending.length,
              defaultValue: 'Show all ({{count}})',
            })}
            testBtnLabel={t('benchmarks.testOnPc', { defaultValue: 'Test on PC' })}
            className={ocrPending.length > 0 ? 'pt-4 border-t border-[var(--border)]' : ''}
            renderPendingFilterBar={renderPendingFilterBar}
            renderPendingEngineCard={renderPendingEngineCard}
            onTestSingle={(id) => void onTestSingleTranslator(id)}
          />
        </div>
      )}
    </div>
  );
};
