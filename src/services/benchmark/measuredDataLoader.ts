import type { RawMeasuredOcrEngine, RawMeasuredTranslatorEngine } from './benchmarkTypes.ts';

let loaded = false;
let loadingPromise: Promise<void> | null = null;
let baselineTranslatorsRaw: Record<string, RawMeasuredTranslatorEngine> = {};
let baselineOcrRaw: Record<string, RawMeasuredOcrEngine> = {};

const listeners = new Set<() => void>();

export function isMeasuredBenchmarkDataLoaded(): boolean {
  return loaded;
}

export function getBaselineTranslatorsRaw(): Record<string, RawMeasuredTranslatorEngine> {
  return baselineTranslatorsRaw;
}

export function getBaselineOcrRaw(): Record<string, RawMeasuredOcrEngine> {
  return baselineOcrRaw;
}

export function onMeasuredBenchmarkDataLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Dynamically loads the ~480 kB raw measured benchmark JSON datasets on demand
 * (only when the Benchmarks tab or a translator info tooltip is opened).
 * Deduplicates concurrent calls and notifies subscribers once hydrated.
 */
export async function loadMeasuredBenchmarkData(): Promise<void> {
  if (isMeasuredBenchmarkDataLoaded()) return;
  if (!loadingPromise) {
    const loadPair =
      typeof window !== 'undefined'
        ? Promise.all([
            import('../../data/measuredTranslatorRaw.json'),
            import('../../data/measuredOcrRaw.json'),
          ])
        : Promise.all([
            import('../../data/measuredTranslatorRaw.json', { with: { type: 'json' } }),
            import('../../data/measuredOcrRaw.json', { with: { type: 'json' } }),
          ]);

    loadingPromise = loadPair
      .then(([trMod, ocrMod]) => {
        const trData = (trMod as { default?: unknown }).default ?? trMod;
        const ocrData = (ocrMod as { default?: unknown }).default ?? ocrMod;
        baselineTranslatorsRaw = trData as Record<string, RawMeasuredTranslatorEngine>;
        baselineOcrRaw = ocrData as Record<string, RawMeasuredOcrEngine>;
        loaded = true;
        for (const listener of listeners) {
          listener();
        }
      })
      .catch((err) => {
        loadingPromise = null;
        throw err;
      });
  }
  return loadingPromise;
}
