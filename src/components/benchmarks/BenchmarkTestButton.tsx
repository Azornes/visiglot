import React, { useState, useEffect } from 'react';
import { Loader2, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  resolveBenchmarkButtonState,
  type BenchmarkButtonVisualState,
} from './benchmarkPresentation';

export interface BenchmarkTestButtonProps {
  engineId: string;
  testingEngineId: string | null;
  isStopping?: boolean;
  isBatchRunning?: boolean;
  testActionLabel: string;
  onTest: () => void;
  onStopTest: () => void;
  size?: 'sm' | 'md';
  className?: string;
  'data-testid'?: string;
}

export type { BenchmarkButtonVisualState };

/**
 * Robust action button for OCR & Translator benchmarks.
 * When idle, displays the current action label (e.g. "Odśwież pomiar" / "Przetestuj ponownie").
 * When actively testing this engine, displays "Testowanie..." with a spinner.
 * When hovered while testing, dynamically transforms into "Zatrzymaj" (Stop) with danger styling,
 * allowing the user to immediately abort/cancel the running benchmark.
 */
export const BenchmarkTestButton: React.FC<BenchmarkTestButtonProps> = ({
  engineId,
  testingEngineId,
  isStopping = false,
  isBatchRunning = false,
  testActionLabel,
  onTest,
  onStopTest,
  size = 'md',
  className = '',
  'data-testid': testId,
}) => {
  const { t } = useTranslation();
  const [isHovered, setIsHovered] = useState(false);

  const visualState = resolveBenchmarkButtonState(
    engineId,
    testingEngineId,
    isStopping,
    isBatchRunning,
    isHovered
  );
  const isCurrentTesting = testingEngineId === engineId;

  // Reset hover state whenever the active engine changes or stops
  useEffect(() => {
    if (!isCurrentTesting) {
      setIsHovered(false);
    }
  }, [isCurrentTesting]);

  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-[9.5px]'
      : 'px-2.5 py-1 text-[10.5px]';

  // 1. Stopping state (user clicked stop, waiting for current async step to finish)
  if (visualState === 'stopping') {
    return (
      <button
        type="button"
        disabled
        data-testid={testId || `stopping-test-${engineId}`}
        className={`min-w-[105px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300 font-bold ${sizeClasses} cursor-wait opacity-80 whitespace-nowrap select-none ${className}`}
      >
        <Loader2 size={size === 'sm' ? 10 : 11} className="animate-spin text-amber-400 shrink-0" />
        <span>{t('benchmarks.stoppingTest', { defaultValue: 'Zatrzymywanie...' })}</span>
      </button>
    );
  }

  // 2. Engine is actively being tested (normal or hovered to stop)
  if (visualState === 'testing' || visualState === 'hover_stop') {
    return (
      <button
        type="button"
        data-testid={testId || `active-test-${engineId}`}
        onClick={(ev) => {
          ev.stopPropagation();
          onStopTest();
        }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        title={t('benchmarks.clickToStop', {
          defaultValue: 'Kliknij, aby zatrzymać testowanie tego silnika',
        })}
        className={`group relative min-w-[105px] inline-flex items-center justify-center rounded-lg border font-bold transition-all whitespace-nowrap cursor-pointer select-none ${sizeClasses} ${
          visualState === 'hover_stop'
            ? 'bg-red-600 border-red-500 text-white shadow-sm'
            : 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-red-600 hover:text-white hover:border-red-500'
        } ${className}`}
      >
        {visualState === 'hover_stop' ? (
          <span className="inline-flex items-center gap-1.5 text-white">
            <Square size={size === 'sm' ? 9 : 10} className="fill-current shrink-0" />
            <span>{t('benchmarks.stopTestBtn', { defaultValue: 'Zatrzymaj' })}</span>
          </span>
        ) : (
          <>
            <span className="group-hover:hidden inline-flex items-center gap-1.5 text-amber-300">
              <Loader2 size={size === 'sm' ? 10 : 11} className="animate-spin text-amber-400 shrink-0" />
              <span>{t('benchmarks.testingEngine', { defaultValue: 'Testowanie...' })}</span>
            </span>
            <span className="hidden group-hover:inline-flex items-center gap-1.5 text-white">
              <Square size={size === 'sm' ? 9 : 10} className="fill-current shrink-0" />
              <span>{t('benchmarks.stopTestBtn', { defaultValue: 'Zatrzymaj' })}</span>
            </span>
          </>
        )}
      </button>
    );
  }

  // 3. Idle state or disabled when another engine / batch is running
  const isOtherDisabled = visualState === 'other_disabled';
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={isOtherDisabled}
      onClick={(ev) => {
        ev.stopPropagation();
        onTest();
      }}
      className={`inline-flex items-center justify-center rounded-lg border font-bold transition-colors whitespace-nowrap ${sizeClasses} ${
        isOtherDisabled
          ? 'bg-[var(--control-bg)] opacity-40 border-[var(--border)] text-[var(--fg-dim)] cursor-not-allowed'
          : 'bg-[var(--control-bg)] hover:bg-[var(--accent)] hover:text-white border-[var(--border)] text-[var(--fg-heading)] cursor-pointer'
      } ${className}`}
    >
      {testActionLabel}
    </button>
  );
};
