export interface TtsPhaseLike {
  phase: string;
  model?: string | null;
  backend?: string | null;
  message?: string | null;
  progress?: number | null;
  modelLoaded?: boolean | null;
  detail?: string | null;
  chunkIndex?: number | null;
  chunkTotal?: number | null;
}

export type TtsPhaseTranslateFn = (
  key: string,
  opts: { defaultValue: string } & Record<string, unknown>
) => string;

export type TtsModelBadgeState = 'starting' | 'loading' | 'loaded' | null;

export interface TtsPhaseDisplay {
  label: string;
  tone: 'processing' | 'loading' | 'working' | 'errored' | 'neutral';
  modelBadge: TtsModelBadgeState;
  modelBadgeLabel: string | null;
  /** When true, the backend is busy preparing/loading the model before audio generation advances. */
  isIndeterminateLoad: boolean;
  /** 0..100 numeric model load progress when reported by audio.cpp `--load-progress 1`. */
  modelLoadPct: number | null;
  /** Short card badge label suitable for individual segment cards (e.g. "Ładowanie modelu..."). */
  compactLabel: string;
}

function normalizePhasePct(progress: number | null | undefined): number | null {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) return null;
  const pct = progress <= 1 ? progress * 100 : progress;
  if (pct < 0 || pct > 100) return null;
  return Math.round(pct);
}

export function resolveTtsPhaseDisplay(
  ev: TtsPhaseLike | null | undefined,
  t: TtsPhaseTranslateFn,
  fallbackLabel: string
): TtsPhaseDisplay {
  if (!ev) {
    return {
      label: fallbackLabel,
      tone: 'processing',
      modelBadge: null,
      modelBadgeLabel: null,
      isIndeterminateLoad: false,
      modelLoadPct: null,
      compactLabel: fallbackLabel,
    };
  }

  const phase = (ev.phase || '').trim().toLowerCase();
  const model = (ev.model || '').trim() || 'TTS';
  const backend = (ev.backend || '').trim();
  const pct = normalizePhasePct(ev.progress);
  const chunkSuffix =
    typeof ev.chunkIndex === 'number' &&
    typeof ev.chunkTotal === 'number' &&
    ev.chunkTotal > 1
      ? ` (${ev.chunkIndex}/${ev.chunkTotal})`
      : '';

  const modelBadge: TtsModelBadgeState =
    phase === 'starting_server'
      ? 'starting'
      : phase === 'loading_model' || phase === 'warming_up'
        ? 'loading'
        : ev.modelLoaded === true || phase === 'model_loaded'
          ? 'loaded'
          : ev.modelLoaded === false && backend.toLowerCase() === 'audiocpp'
            ? 'loading'
            : null;

  const modelBadgeLabel =
    modelBadge === 'starting'
      ? t('ttsPhase.badgeStarting', { defaultValue: 'Server starting' })
      : modelBadge === 'loading'
        ? t('ttsPhase.badgeLoading', { defaultValue: 'Loading model' })
        : modelBadge === 'loaded'
          ? t('ttsPhase.badgeLoaded', { defaultValue: 'Model loaded' })
          : null;

  switch (phase) {
    case 'starting': {
      const label = t('ttsPhase.starting', { defaultValue: 'Preparing synthesis...' });
      return {
        label,
        tone: 'neutral',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: label,
      };
    }
    case 'starting_server': {
      const backendLabel = ev.detail?.trim() || backend || 'audio.cpp';
      const label = t('ttsPhase.startingServer', {
        backend: backendLabel,
        defaultValue: 'Starting audio.cpp server ({{backend}})…',
      });
      return {
        label,
        tone: 'loading',
        modelBadge: 'starting',
        modelBadgeLabel: t('ttsPhase.badgeStarting', { defaultValue: 'Server starting' }),
        isIndeterminateLoad: true,
        modelLoadPct: null,
        compactLabel: t('ttsPhase.compactStartingServer', { defaultValue: 'Starting server…' }),
      };
    }
    case 'loading_model': {
      const label =
        pct !== null
          ? t('ttsPhase.loadingModelPct', {
              model,
              pct,
              defaultValue: 'Loading model {{model}} ({{pct}}%)…',
            })
          : t('ttsPhase.loadingModel', {
              model,
              defaultValue: 'Loading model {{model}}…',
            });
      return {
        label,
        tone: 'loading',
        modelBadge: 'loading',
        modelBadgeLabel: t('ttsPhase.badgeLoading', { defaultValue: 'Loading model' }),
        isIndeterminateLoad: pct === null,
        modelLoadPct: pct,
        compactLabel:
          pct !== null
            ? t('ttsPhase.compactLoadingPct', { pct, defaultValue: 'Loading {{pct}}%…' })
            : t('ttsPhase.compactLoading', { defaultValue: 'Loading model…' }),
      };
    }
    case 'warming_up': {
      const label = t('ttsPhase.warmingUp', {
        model,
        defaultValue: 'Warming up {{model}} (CUDA graphs)…',
      });
      return {
        label,
        tone: 'loading',
        modelBadge: 'loading',
        modelBadgeLabel: t('ttsPhase.badgeLoading', { defaultValue: 'Loading model' }),
        isIndeterminateLoad: pct === null,
        modelLoadPct: pct,
        compactLabel: t('ttsPhase.compactWarmingUp', { defaultValue: 'Warming up…' }),
      };
    }
    case 'model_loaded': {
      const label = t('ttsPhase.modelLoaded', {
        model,
        defaultValue: 'Model {{model}} loaded — synthesizing…',
      });
      return {
        label,
        tone: 'working',
        modelBadge: 'loaded',
        modelBadgeLabel: t('ttsPhase.badgeLoaded', { defaultValue: 'Model loaded' }),
        isIndeterminateLoad: false,
        modelLoadPct: 100,
        compactLabel: t('ttsPhase.compactSynthesizing', { defaultValue: 'Synthesizing…' }),
      };
    }
    case 'synthesizing': {
      const label =
        chunkSuffix
          ? t('ttsPhase.synthesizingChunk', {
              current: ev.chunkIndex,
              total: ev.chunkTotal,
              defaultValue: 'Synthesizing audio (chunk {{current}}/{{total}})…',
            })
          : t('ttsPhase.synthesizing', { defaultValue: 'Synthesizing audio…' });
      return {
        label,
        tone: 'processing',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: `${t('ttsPhase.compactSynthesizing', { defaultValue: 'Synthesizing…' })}${chunkSuffix}`,
      };
    }
    case 'postprocessing': {
      const label = t('ttsPhase.postprocessing', {
        defaultValue: 'Encoding and analyzing audio…',
      });
      return {
        label,
        tone: 'processing',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: t('ttsPhase.compactPostprocessing', { defaultValue: 'Encoding…' }),
      };
    }
    case 'verifying_asr': {
      const label = t('ttsPhase.verifyingAsr', {
        defaultValue: 'Verifying audio with ASR…',
      });
      return {
        label,
        tone: 'processing',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: t('ttsPhase.compactVerifyingAsr', { defaultValue: 'ASR check…' }),
      };
    }
    case 'verifying_speaker': {
      const label = t('ttsPhase.verifyingSpeaker', {
        defaultValue: 'Checking voice similarity…',
      });
      return {
        label,
        tone: 'processing',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: t('ttsPhase.compactVerifyingSpeaker', { defaultValue: 'Voice ID…' }),
      };
    }
    case 'cached': {
      const label = t('ttsPhase.cached', { defaultValue: 'Loaded cached audio' });
      return {
        label,
        tone: 'working',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: label,
      };
    }
    case 'completed': {
      const label = t('ttsPhase.completed', { defaultValue: 'Generation finished' });
      return {
        label,
        tone: 'working',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: label,
      };
    }
    case 'failed': {
      const errDetail = ev.detail?.trim() || ev.message?.trim() || '';
      const label = errDetail
        ? t('ttsPhase.failedDetail', {
            error: errDetail,
            defaultValue: 'Generation failed: {{error}}',
          })
        : t('ttsPhase.failed', { defaultValue: 'Generation failed' });
      return {
        label,
        tone: 'errored',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: t('ttsPhase.failed', { defaultValue: 'Generation failed' }),
      };
    }
    case 'unloaded': {
      const label = t('ttsPhase.unloaded', {
        defaultValue: 'Model unloaded (idle timeout)',
      });
      return {
        label,
        tone: 'neutral',
        modelBadge: null,
        modelBadgeLabel: null,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: label,
      };
    }
    default: {
      const label = ev.message?.trim() || fallbackLabel;
      return {
        label,
        tone: 'processing',
        modelBadge,
        modelBadgeLabel,
        isIndeterminateLoad: false,
        modelLoadPct: null,
        compactLabel: label,
      };
    }
  }
}

export function getModelBadgeColorVar(badge: TtsModelBadgeState): string {
  switch (badge) {
    case 'starting':
    case 'loading':
      return 'var(--c-new)';
    case 'loaded':
      return 'var(--c-working)';
    default:
      return 'var(--fg-dim)';
  }
}

export function getPhaseToneColorVar(tone: TtsPhaseDisplay['tone']): string {
  switch (tone) {
    case 'loading':
      return 'var(--c-new)';
    case 'working':
      return 'var(--c-working)';
    case 'errored':
      return 'var(--c-errored)';
    case 'neutral':
      return 'var(--fg-dim)';
    default:
      return 'var(--c-processing)';
  }
}
