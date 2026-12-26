import type { ReactNode } from 'react';
import type { CudaGpuInfo, DynamicExtensionInfo, PluginConfigField } from '../../types/index.ts';
import type { ActiveEngineStatusSummary } from '../common/ActiveEngineConfigCard.tsx';
import {
  getPluginDescriptor,
  normalizePluginId,
  stripPluginPrefixes,
} from '../../utils/pluginSchemas.ts';

export interface RenderActiveEngineCardArgs {
  cleanId: string;
  titleName?: string;
  icon?: ReactNode;
  dynamicSchema?: PluginConfigField[];
  statusSummary?: ActiveEngineStatusSummary | null;
  statusActions?: ReactNode;
  openCardId?: string | null;
  children?: ReactNode;
  rendererFooter?: ReactNode;
  cardFooter?: ReactNode;
}

export interface ResolveActiveEngineCardInput {
  rawEngineId?: string | null;
  defaultEngineId: string;
  category?: 'ocr' | 'translator' | 'speech' | 'tts';
  canonicalizeId?: (id: string) => string;
  dynamicExtensions?: readonly DynamicExtensionInfo[];
  matchDynamicExtension?: (
    ext: DynamicExtensionInfo,
    strippedRawId: string,
    normalizedId: string
  ) => boolean;
  useDynamicIdAsNormalized?: boolean;
  keepDynamicPrefixWhenConfigured?: boolean;
  specialCards?: Record<string, RenderActiveEngineCardArgs>;
  customMatch?: (ctx: {
    rawId: string;
    normalizedId: string;
    hasConfig: boolean;
    dynamicMatch?: DynamicExtensionInfo;
  }) => RenderActiveEngineCardArgs | null | undefined;
  configIcon: ReactNode;
  getConfiguredExtras?: (normalizedId: string) => {
    statusActions?: ReactNode;
    rendererFooter?: ReactNode;
  };
  fallback: {
    icon: ReactNode;
    statusIcon?: ReactNode;
    defaultDescription: string;
    readyTitle: string;
    actions?: ReactNode;
    resolveTitleAndDesc?: (ctx: {
      rawId: string;
      normalizedId: string;
      dynamicMatch?: DynamicExtensionInfo;
    }) => {
      cardTitle?: string;
      sectionTitle?: string;
      sectionDescription?: string;
    };
  };
}

/**
 * Resolves the unified props for `renderActiveEngineCard` across Translation, OCR, Speech, and TTS tabs.
 */
export function resolveActiveEngineCardArgs({
  rawEngineId,
  defaultEngineId,
  category,
  canonicalizeId,
  dynamicExtensions = [],
  matchDynamicExtension,
  useDynamicIdAsNormalized = false,
  keepDynamicPrefixWhenConfigured = false,
  specialCards,
  customMatch,
  configIcon,
  getConfiguredExtras,
  fallback,
}: ResolveActiveEngineCardInput): RenderActiveEngineCardArgs {
  const baseRaw = rawEngineId || defaultEngineId;
  const rawId = canonicalizeId ? canonicalizeId(baseRaw) : baseRaw;
  const strippedRawId = stripPluginPrefixes(rawId);
  const baseNormalized = normalizePluginId(rawId.replace(/^plugin:/, ''), category);
  const dynamicMatch = dynamicExtensions.find((ext) =>
    matchDynamicExtension
      ? matchDynamicExtension(ext, strippedRawId, baseNormalized)
      : ext.id.toLowerCase() === strippedRawId.toLowerCase()
  );
  const normalizedId =
    useDynamicIdAsNormalized && dynamicMatch ? dynamicMatch.id : baseNormalized;

  const special = specialCards?.[rawId] ?? specialCards?.[normalizedId];
  if (special) {
    return special;
  }

  const descriptor = getPluginDescriptor(normalizedId, dynamicMatch?.configSchema);
  const hasConfig =
    descriptor.schema.length > 0 || Boolean(descriptor.capabilities?.modelRequirement);

  if (hasConfig) {
    const extras = getConfiguredExtras?.(normalizedId);
    return {
      cleanId:
        keepDynamicPrefixWhenConfigured && dynamicMatch
          ? `dynamic:${dynamicMatch.id}`
          : normalizedId,
      titleName: dynamicMatch?.name,
      icon: configIcon,
      dynamicSchema: dynamicMatch?.configSchema,
      ...(extras?.statusActions !== undefined ? { statusActions: extras.statusActions } : {}),
      ...(extras?.rendererFooter !== undefined ? { rendererFooter: extras.rendererFooter } : {}),
    };
  }

  const customCard = customMatch?.({
    rawId,
    normalizedId,
    hasConfig,
    dynamicMatch,
  });
  if (customCard) {
    return customCard;
  }

  const resolvedMeta = fallback.resolveTitleAndDesc?.({
    rawId,
    normalizedId,
    dynamicMatch,
  });
  const cardTitle = resolvedMeta?.cardTitle ?? (dynamicMatch?.name || rawId);
  const sectionTitle = resolvedMeta?.sectionTitle ?? (dynamicMatch?.name || rawId);
  const sectionDescription =
    resolvedMeta?.sectionDescription ?? (dynamicMatch?.description || fallback.defaultDescription);

  return {
    cleanId: normalizedId,
    titleName: cardTitle,
    icon: fallback.icon,
    openCardId: rawId,
    statusSummary: {
      sectionTitle,
      sectionDescription,
      title: fallback.readyTitle,
      tone: 'neutral',
      icon: fallback.statusIcon,
      ...(fallback.actions !== undefined ? { actions: fallback.actions } : {}),
    },
  };
}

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
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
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

export interface ModelCenterActiveCardInput {
  descriptor?: { backend: string; displayName: string; runtimeLabel: string } | null;
  modelRef: string;
  runtimeInstalled: boolean;
  modelDownloaded: boolean;
  isLoading: boolean;
  readyOverride?: { title: string; description: string } | null;
  icon: ReactNode;
  renderActions: (ctx: { isReady: boolean; isLoading: boolean }) => ReactNode;
  children?: ReactNode;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
}

/**
 * Builds unified `RenderActiveEngineCardArgs` for a Model Center-backed Speech or TTS engine.
 */
export function buildModelCenterActiveCardArgs({
  descriptor,
  modelRef,
  runtimeInstalled,
  modelDownloaded,
  isLoading,
  readyOverride,
  icon,
  renderActions,
  children,
  t,
}: ModelCenterActiveCardInput): RenderActiveEngineCardArgs | null {
  if (!descriptor) return null;
  const { isReady, statusTitle, statusDesc, tone } = buildModelCenterStatusSummary({
    descriptor,
    modelRef,
    runtimeInstalled,
    modelDownloaded,
    isLoading,
    readyOverride,
    t,
  });

  return {
    cleanId: descriptor.backend,
    titleName: descriptor.displayName,
    icon,
    openCardId: null,
    statusSummary: {
      sectionTitle: descriptor.displayName,
      sectionDescription: statusDesc,
      title: statusTitle,
      tone,
      actions: renderActions({ isReady, isLoading }),
    },
    ...(children !== undefined ? { children } : {}),
  };
}
