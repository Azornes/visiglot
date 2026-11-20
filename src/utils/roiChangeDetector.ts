/**
 * Pure ROI Change Detection & Stability Debouncer.
 * Tracks frame signatures (perceptual hash or base64 sample) across ticks:
 * - Ignores identical static frames
 * - Waits for `stabilizeMs` after a visual change so fading/typing game dialogue settles
 * - Emits `shouldTriggerOcr: true` exactly once per settled change.
 */

export interface RoiChangeDetectorConfig {
  /** Minimum normalized delta in [0, 1] required to consider a frame visually changed. */
  changeThreshold?: number;
  /** How long the changed frame must remain stable before triggering OCR (ms). */
  stabilizeMs?: number;
  /** Minimum interval between consecutive OCR triggers (ms). */
  minTriggerIntervalMs?: number;
}

export interface RoiChangeEvaluation {
  status: 'initial' | 'unchanged' | 'changing' | 'stabilizing' | 'triggered';
  delta: number;
  shouldTriggerOcr: boolean;
}

const DEFAULT_CHANGE_THRESHOLD = 0.04;
const DEFAULT_STABILIZE_MS = 220;
const DEFAULT_MIN_TRIGGER_INTERVAL_MS = 350;

/**
 * Computes a deterministic 64-byte sampled fingerprint from a base64 image payload or frame string.
 * Fast enough to run in < 0.2ms on every watch tick without canvas decoding overhead.
 */
export function computeFrameSignature(payload: string): Uint8Array {
  const bins = 64;
  const sig = new Uint8Array(bins);
  if (!payload) return sig;

  // Strip optional data URL prefix so only image bytes contribute
  const commaIdx = payload.indexOf(',');
  const data = commaIdx >= 0 && commaIdx < 64 ? payload.slice(commaIdx + 1) : payload;
  const len = data.length;
  if (len === 0) return sig;

  const step = Math.max(1, Math.floor(len / (bins * 4)));
  for (let i = 0; i < bins; i++) {
    let acc = 0;
    const start = Math.floor((i * len) / bins);
    const end = Math.min(len, start + step * 4);
    for (let j = start; j < end; j += step) {
      acc = (acc * 31 + data.charCodeAt(j)) & 0xff;
    }
    sig[i] = acc;
  }
  return sig;
}

/**
 * Normalized L1 difference in [0, 1] between two frame signatures.
 */
export function computeSignatureDelta(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let diffSum = 0;
  for (let i = 0; i < len; i++) {
    diffSum += Math.abs(a[i] - b[i]) / 255;
  }
  return diffSum / len;
}

export class RoiStabilityTracker {
  private readonly changeThreshold: number;
  private readonly stabilizeMs: number;
  private readonly minTriggerIntervalMs: number;

  private lastCommittedSig: Uint8Array | null = null;
  private pendingSig: Uint8Array | null = null;
  private pendingSinceMs = 0;
  private lastTriggeredMs = 0;

  constructor(config: RoiChangeDetectorConfig = {}) {
    this.changeThreshold = config.changeThreshold ?? DEFAULT_CHANGE_THRESHOLD;
    this.stabilizeMs = config.stabilizeMs ?? DEFAULT_STABILIZE_MS;
    this.minTriggerIntervalMs =
      config.minTriggerIntervalMs ?? DEFAULT_MIN_TRIGGER_INTERVAL_MS;
  }

  reset(): void {
    this.lastCommittedSig = null;
    this.pendingSig = null;
    this.pendingSinceMs = 0;
    this.lastTriggeredMs = 0;
  }

  evaluate(signature: Uint8Array, nowMs: number): RoiChangeEvaluation {
    if (!this.lastCommittedSig) {
      this.lastCommittedSig = signature;
      this.lastTriggeredMs = nowMs;
      return { status: 'initial', delta: 1, shouldTriggerOcr: true };
    }

    const deltaFromCommitted = computeSignatureDelta(this.lastCommittedSig, signature);

    if (deltaFromCommitted < this.changeThreshold) {
      this.pendingSig = null;
      this.pendingSinceMs = 0;
      return { status: 'unchanged', delta: deltaFromCommitted, shouldTriggerOcr: false };
    }

    // Frame differs from last committed frame — check if it is still animating or now stable
    if (!this.pendingSig) {
      this.pendingSig = signature;
      this.pendingSinceMs = nowMs;
      return { status: 'changing', delta: deltaFromCommitted, shouldTriggerOcr: false };
    }

    const deltaFromPending = computeSignatureDelta(this.pendingSig, signature);
    if (deltaFromPending >= this.changeThreshold) {
      // Still changing (e.g. typewriter text animation) -> reset stability window
      this.pendingSig = signature;
      this.pendingSinceMs = nowMs;
      return { status: 'changing', delta: deltaFromCommitted, shouldTriggerOcr: false };
    }

    const stableDuration = nowMs - this.pendingSinceMs;
    const sinceLastTrigger = nowMs - this.lastTriggeredMs;
    if (stableDuration >= this.stabilizeMs && sinceLastTrigger >= this.minTriggerIntervalMs) {
      this.lastCommittedSig = signature;
      this.pendingSig = null;
      this.pendingSinceMs = 0;
      this.lastTriggeredMs = nowMs;
      return { status: 'triggered', delta: deltaFromCommitted, shouldTriggerOcr: true };
    }

    return { status: 'stabilizing', delta: deltaFromCommitted, shouldTriggerOcr: false };
  }
}
