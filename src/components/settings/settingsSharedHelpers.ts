import type { CudaGpuInfo } from '../../types';

export type PluginBadgeTone = 'success' | 'warning' | 'info' | 'blue' | 'purple' | 'accent';

const BADGE_TONE_CLASSES: Record<PluginBadgeTone, string> = {
  success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  warning: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  info: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  blue: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  purple: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  accent: 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/30',
};

/**
 * Returns Tailwind classes for a plugin status badge in Settings shortcut rows.
 */
export function getPluginBadgeClassName(
  tone: PluginBadgeTone = 'success',
  extraClassName?: string
): string {
  const base = 'text-[10px] px-1.5 py-0.5 rounded font-medium border';
  const toneClass = BADGE_TONE_CLASSES[tone];
  return extraClassName ? `${base} ${toneClass} ${extraClassName}` : `${base} ${toneClass}`;
}

/**
 * Filters detected CUDA GPUs down to selectable devices with a valid CUDA index.
 */
export function filterSelectableCudaGpus(gpus: readonly CudaGpuInfo[]): CudaGpuInfo[] {
  return gpus.filter((g) => g.selectable && g.cudaIndex != null);
}

export interface ModelCenterStatusSummaryInput {
  descriptor: { runtimeLabel: string };
  modelRef: string;
  runtimeInstalled: boolean;
  modelDownloaded: boolean;
  isLoading: boolean;
  readyOverride?: { title: string; description: string } | null;
  t: (key: string, opts?: Record<string, unknown>) => string;
}

export interface ModelCenterStatusSummaryResult {
  isReady: boolean;
  tone: 'ready' | 'warning' | 'neutral';
  statusTitle: string;
  statusDesc: string;
}

/**
 * Computes consistent Model Center readiness tone, title, and description for Speech/TTS cards.
 */
export function buildModelCenterStatusSummary({
  descriptor,
  modelRef,
  runtimeInstalled,
  modelDownloaded,
  isLoading,
  readyOverride,
  t,
}: ModelCenterStatusSummaryInput): ModelCenterStatusSummaryResult {
  const isReady = Boolean(readyOverride) || (runtimeInstalled && modelDownloaded);
  let statusTitle = t('settings.runtimeCheckingStatus');
  let statusDesc = t('settings.runtimeModelCenterMissingDesc', {
    runtime: descriptor.runtimeLabel,
    model: modelRef,
  });
  let tone: 'ready' | 'warning' | 'neutral' = 'neutral';

  if (!isLoading) {
    if (isReady) {
      tone = 'ready';
      statusTitle = readyOverride
        ? readyOverride.title
        : t('settings.runtimeModelCenterReadyTitle', {
            runtime: descriptor.runtimeLabel,
          });
      statusDesc = readyOverride
        ? readyOverride.description
        : t('settings.runtimeModelCenterReadyDesc', {
            runtime: descriptor.runtimeLabel,
            model: modelRef,
          });
    } else {
      tone = 'warning';
      statusTitle = !runtimeInstalled
        ? t('settings.runtimeBinaryMissingTitle', {
            runtime: descriptor.runtimeLabel,
          })
        : t('settings.runtimeWeightsMissingTitle', {
            model: modelRef,
          });
    }
  }

  return { isReady, tone, statusTitle, statusDesc };
}
