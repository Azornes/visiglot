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
