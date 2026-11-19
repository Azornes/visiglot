import type { AppSettings } from '../../types';

export interface ResolvedBenchmarkOcrSelection {
  activeOcr: string;
  ppocrTier: string;
}

export interface BenchmarkOcrExecutionProfile {
  device: string;
  tier?: string;
  langMode: string;
}

/**
 * Normalizes a benchmark OCR identifier (including tier-qualified variants such as
 * `pp_ocrv6:tiny` or aliases such as `google_vision_free`) into the corresponding
 * `AppSettings['ocr']` engine identifier and PP-OCRv6 tier.
 */
export function resolveBenchmarkOcrSelection(
  ocrId: string,
  currentTier?: string
): ResolvedBenchmarkOcrSelection {
  let activeOcr = ocrId;
  let ppocrTier = currentTier || 'small';

  if (ocrId === 'pp_ocrv6:tiny') {
    activeOcr = 'pp_ocrv6';
    ppocrTier = 'tiny';
  } else if (ocrId === 'pp_ocrv6:medium') {
    activeOcr = 'pp_ocrv6';
    ppocrTier = 'medium';
  } else if (ocrId === 'pp_ocrv6:small' || ocrId === 'pp_ocrv6') {
    activeOcr = 'pp_ocrv6';
    ppocrTier = 'small';
  } else if (ocrId === 'google_vision_free') {
    activeOcr = 'google_free';
  }

  return { activeOcr, ppocrTier };
}

/**
 * Builds a new `AppSettings` snapshot activating the chosen OCR engine from
 * benchmark recommendations without mutating the input settings object.
 */
export function applyOcrBenchmarkSelection(
  settings: AppSettings,
  ocrId: string
): AppSettings {
  const { activeOcr, ppocrTier } = resolveBenchmarkOcrSelection(
    ocrId,
    settings.ocr.pp_ocrv6_tier
  );

  return {
    ...settings,
    ocr: {
      ...settings.ocr,
      active_engine: activeOcr,
      pp_ocrv6_tier: ppocrTier,
      windows_local: activeOcr === 'windows_ocr',
      google_free: activeOcr === 'google_free',
      tesseract: activeOcr === 'tesseract',
      rapid_ocr: activeOcr === 'rapid_ocr',
      mirage_ocr: activeOcr === 'mirage_ocr',
      pp_ocrv6: activeOcr === 'pp_ocrv6',
      pp_doclayout: activeOcr === 'pp_doclayout',
      baidu: activeOcr === 'baidu',
      capture2text: activeOcr === 'capture2text',
    },
  };
}

/**
 * Builds a new `AppSettings` snapshot activating the chosen translator provider
 * from benchmark recommendations without mutating the input settings object.
 */
export function applyTranslatorBenchmarkSelection(
  settings: AppSettings,
  translatorId: string
): AppSettings {
  return {
    ...settings,
    translation: {
      ...settings.translation,
      active_provider: translatorId,
    },
  };
}

/**
 * Builds a new `AppSettings` snapshot activating both the chosen OCR engine
 * and translator provider in a single atomic update.
 */
export function applyComboBenchmarkSelection(
  settings: AppSettings,
  ocrId: string,
  translatorId: string
): AppSettings {
  return applyTranslatorBenchmarkSelection(
    applyOcrBenchmarkSelection(settings, ocrId),
    translatorId
  );
}

/**
 * Resolves the active hardware/tier execution profile for a given OCR engine ID
 * based on the user's current OCR configuration.
 */
export function resolveActiveOcrExecutionProfile(
  ocrSettings: AppSettings['ocr'],
  engineId: string
): BenchmarkOcrExecutionProfile {
  const lower = engineId.toLowerCase();
  if (lower.startsWith('pp_ocrv6')) {
    return {
      device: ocrSettings.pp_ocrv6_device || 'cpu',
      tier: engineId.split(':')[1] || ocrSettings.pp_ocrv6_tier || 'small',
      langMode: 'scene-aware (auto/eng)',
    };
  }
  if (lower === 'rapid_ocr') {
    return {
      device: ocrSettings.rapid_ocr_device || 'cpu',
      langMode: 'scene-aware (auto/eng)',
    };
  }
  if (lower === 'pp_doclayout') {
    return {
      device: ocrSettings.pp_doclayout_device || 'cpu',
      langMode: 'layout-23-classes',
    };
  }
  return {
    device: lower === 'ocr_space' || lower === 'google_vision_ocr' ? 'cloud' : 'cpu',
    langMode: 'scene-aware (auto/eng)',
  };
}
