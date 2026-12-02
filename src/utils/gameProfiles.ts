import type { AppSettings, GlossaryEntry } from '../types/index.ts';

export interface GameProfileRoiBounds {
  x: number;
  y: number;
  x2: number;
  y2: number;
}

export interface GameProfileRoiSlot {
  id: string;
  name: string;
  bounds: GameProfileRoiBounds;
  shortcutIndex?: number;
}

export interface GameSceneProfile {
  id: string;
  name: string;
  sourceLang: string;
  targetLang: string;
  ocrEngine: string;
  translationProvider: string;
  roiMode: 'off' | 'on' | 'saved';
  roiBounds?: GameProfileRoiBounds;
  /** Multiple named ROI zones (e.g., Dialogue Box, Item Tooltip, Menu) switchable via Alt+1/2/3. */
  roiSlots?: GameProfileRoiSlot[];
  activeRoiSlotId?: string;
  /** Comma-separated executable names or window title substrings for automatic profile switching. */
  processMatch?: string;
  /** Optional ordered fallback translation providers when primary fails. */
  fallbackProviders?: string[];
  /** Enable rolling dialogue context for LLM providers on this profile. */
  rollingContextEnabled?: boolean;
  gameMode: boolean;
  gameHudMode: 'floating' | 'inplace';
  glossaryEnabled: boolean;
  glossarySnapshot?: GlossaryEntry[];
  builtIn?: boolean;
  updatedAt: number;
}

const STORAGE_KEY = 'visiglot_game_profiles_v1';
const ACTIVE_PROFILE_KEY = 'visiglot_active_game_profile_v1';
const AUTO_SWITCH_KEY = 'visiglot_auto_switch_profiles_v1';

export const BUILTIN_GAME_PROFILES: readonly GameSceneProfile[] = [
  {
    id: 'builtin-rpg-en-pl',
    name: 'RPG (EN → PL)',
    sourceLang: 'en',
    targetLang: 'pl',
    ocrEngine: 'windows_ocr',
    translationProvider: 'GoogleFree',
    roiMode: 'on',
    gameMode: true,
    gameHudMode: 'inplace',
    glossaryEnabled: true,
    rollingContextEnabled: true,
    fallbackProviders: ['GoogleFree'],
    builtIn: true,
    updatedAt: 0,
  },
  {
    id: 'builtin-vn-ja-pl',
    name: 'Visual Novel (JA → PL)',
    sourceLang: 'ja',
    targetLang: 'pl',
    ocrEngine: 'rapid_ocr',
    translationProvider: 'DeepL',
    roiMode: 'saved',
    gameMode: true,
    gameHudMode: 'floating',
    glossaryEnabled: true,
    rollingContextEnabled: true,
    fallbackProviders: ['GoogleFree'],
    builtIn: true,
    updatedAt: 0,
  },
  {
    id: 'builtin-donghua-zh-pl',
    name: 'Donghua / Xianxia (ZH → PL)',
    sourceLang: 'zh',
    targetLang: 'pl',
    ocrEngine: 'pp_ocrv6',
    translationProvider: 'GoogleFree',
    roiMode: 'saved',
    processMatch: 'mpv.exe, vlc.exe, potplayermini64.exe',
    gameMode: true,
    gameHudMode: 'inplace',
    glossaryEnabled: true,
    rollingContextEnabled: true,
    fallbackProviders: ['GoogleFree'],
    builtIn: true,
    updatedAt: 0,
  },
];

function sanitizeBounds(raw: unknown): GameProfileRoiBounds | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const b = raw as Record<string, unknown>;
  const x = Number(b.x);
  const y = Number(b.y);
  const x2 = Number(b.x2);
  const y2 = Number(b.y2);
  if ([x, y, x2, y2].every((v) => Number.isFinite(v))) {
    return { x, y, x2, y2 };
  }
  return undefined;
}

function sanitizeRoiSlots(raw: unknown): GameProfileRoiSlot[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const slots: GameProfileRoiSlot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `roi-${i + 1}`;
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `ROI #${i + 1}`;
    const bounds = sanitizeBounds(obj.bounds);
    if (!bounds) continue;
    slots.push({
      id,
      name,
      bounds,
      shortcutIndex: Number.isInteger(Number(obj.shortcutIndex)) ? Number(obj.shortcutIndex) : i + 1,
    });
  }
  return slots.length > 0 ? slots : undefined;
}

export function sanitizeGameProfile(raw: unknown): GameSceneProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '';
  if (!id || !name) return null;

  const roiMode =
    obj.roiMode === 'off' || obj.roiMode === 'on' || obj.roiMode === 'saved'
      ? obj.roiMode
      : 'on';

  const roiBounds = sanitizeBounds(obj.roiBounds);
  const roiSlots = sanitizeRoiSlots(obj.roiSlots);
  const fallbackProviders = Array.isArray(obj.fallbackProviders)
    ? obj.fallbackProviders.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : undefined;

  return {
    id,
    name,
    sourceLang: typeof obj.sourceLang === 'string' && obj.sourceLang.trim() ? obj.sourceLang.trim() : 'auto',
    targetLang: typeof obj.targetLang === 'string' && obj.targetLang.trim() ? obj.targetLang.trim() : 'pl',
    ocrEngine: typeof obj.ocrEngine === 'string' && obj.ocrEngine.trim() ? obj.ocrEngine.trim() : 'windows_ocr',
    translationProvider:
      typeof obj.translationProvider === 'string' && obj.translationProvider.trim()
        ? obj.translationProvider.trim()
        : 'GoogleFree',
    roiMode,
    roiBounds,
    roiSlots,
    activeRoiSlotId:
      typeof obj.activeRoiSlotId === 'string' && obj.activeRoiSlotId.trim()
        ? obj.activeRoiSlotId.trim()
        : undefined,
    processMatch:
      typeof obj.processMatch === 'string' && obj.processMatch.trim()
        ? obj.processMatch.trim()
        : undefined,
    fallbackProviders: fallbackProviders && fallbackProviders.length > 0 ? fallbackProviders : undefined,
    rollingContextEnabled:
      obj.rollingContextEnabled === undefined ? undefined : Boolean(obj.rollingContextEnabled),
    gameMode: Boolean(obj.gameMode),
    gameHudMode: obj.gameHudMode === 'floating' ? 'floating' : 'inplace',
    glossaryEnabled: Boolean(obj.glossaryEnabled),
    glossarySnapshot: Array.isArray(obj.glossarySnapshot)
      ? (obj.glossarySnapshot as GlossaryEntry[])
      : undefined,
    builtIn: Boolean(obj.builtIn),
    updatedAt: Number.isFinite(Number(obj.updatedAt)) ? Number(obj.updatedAt) : Date.now(),
  };
}

export function loadGameProfiles(): GameSceneProfile[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [...BUILTIN_GAME_PROFILES];
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...BUILTIN_GAME_PROFILES];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...BUILTIN_GAME_PROFILES];
    const custom = parsed
      .map(sanitizeGameProfile)
      .filter((p): p is GameSceneProfile => p !== null);
    if (custom.length === 0) return [...BUILTIN_GAME_PROFILES];
    return custom;
  } catch {
    return [...BUILTIN_GAME_PROFILES];
  }
}

export function saveGameProfiles(profiles: readonly GameSceneProfile[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
    window.dispatchEvent(new CustomEvent('visiglot-game-profiles-updated', { detail: profiles }));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActiveGameProfileId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(ACTIVE_PROFILE_KEY) || null;
  } catch {
    return null;
  }
}

export function saveActiveGameProfileId(id: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (id) {
      window.localStorage.setItem(ACTIVE_PROFILE_KEY, id);
    } else {
      window.localStorage.removeItem(ACTIVE_PROFILE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadAutoSwitchProfilesEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(AUTO_SWITCH_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAutoSwitchProfilesEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AUTO_SWITCH_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function createProfileFromSettings(
  name: string,
  settings: AppSettings,
  options: {
    includeGlossarySnapshot?: boolean;
    id?: string;
    processMatch?: string;
    existingRoiSlots?: GameProfileRoiSlot[];
    activeRoiSlotId?: string;
    fallbackProviders?: string[];
    rollingContextEnabled?: boolean;
  } = {}
): GameSceneProfile {
  const trimmedName = name.trim() || 'Custom Profile';
  const hasSavedBounds =
    settings.ocr.last_ocr_x2 > settings.ocr.last_ocr_x &&
    settings.ocr.last_ocr_y2 > settings.ocr.last_ocr_y;

  const currentBounds = hasSavedBounds
    ? {
        x: settings.ocr.last_ocr_x,
        y: settings.ocr.last_ocr_y,
        x2: settings.ocr.last_ocr_x2,
        y2: settings.ocr.last_ocr_y2,
      }
    : undefined;

  const roiSlots =
    options.existingRoiSlots && options.existingRoiSlots.length > 0
      ? options.existingRoiSlots
      : currentBounds
        ? [{ id: 'roi-1', name: 'ROI 1', bounds: currentBounds, shortcutIndex: 1 }]
        : undefined;

  return {
    id:
      options.id ||
      `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: trimmedName,
    sourceLang: settings.translation.source_language || 'auto',
    targetLang: settings.translation.target_language || 'pl',
    ocrEngine: settings.ocr.active_engine || 'windows_ocr',
    translationProvider: settings.translation.active_provider || 'GoogleFree',
    roiMode: settings.ocr.last_ocr_area_mode || 'on',
    roiBounds: currentBounds,
    roiSlots,
    activeRoiSlotId: options.activeRoiSlotId || roiSlots?.[0]?.id,
    processMatch: options.processMatch?.trim() || undefined,
    fallbackProviders: options.fallbackProviders,
    rollingContextEnabled: options.rollingContextEnabled,
    gameMode: Boolean(settings.translation.game_mode),
    gameHudMode: settings.translation.game_hud_mode === 'floating' ? 'floating' : 'inplace',
    glossaryEnabled: Boolean(settings.translation.glossary_enabled),
    glossarySnapshot: options.includeGlossarySnapshot
      ? [...(settings.translation.glossary_entries || [])]
      : undefined,
    builtIn: false,
    updatedAt: Date.now(),
  };
}

/**
 * Builds a GameSceneProfile directly from a Benchmark Advisor E2E combo recommendation.
 */
export function createProfileFromBenchmarkCombo(params: {
  name: string;
  ocrEngine: string;
  translationProvider: string;
  sourceLang?: string;
  targetLang?: string;
  gameMode?: boolean;
  gameHudMode?: 'floating' | 'inplace';
}): GameSceneProfile {
  return {
    id: `profile-bench-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim() || `${params.ocrEngine} + ${params.translationProvider}`,
    sourceLang: params.sourceLang || 'auto',
    targetLang: params.targetLang || 'pl',
    ocrEngine: params.ocrEngine,
    translationProvider: params.translationProvider,
    roiMode: 'on',
    gameMode: params.gameMode ?? true,
    gameHudMode: params.gameHudMode ?? 'inplace',
    glossaryEnabled: true,
    rollingContextEnabled: true,
    fallbackProviders: ['GoogleFree'],
    builtIn: false,
    updatedAt: Date.now(),
  };
}

export function applyRoiSlotToSettings(
  settings: AppSettings,
  slot: GameProfileRoiSlot
): AppSettings {
  return {
    ...settings,
    ocr: {
      ...settings.ocr,
      last_ocr_area_mode: 'saved',
      last_ocr_x: slot.bounds.x,
      last_ocr_y: slot.bounds.y,
      last_ocr_x2: slot.bounds.x2,
      last_ocr_y2: slot.bounds.y2,
    },
  };
}

export function applyProfileToSettings(
  settings: AppSettings,
  profile: GameSceneProfile
): AppSettings {
  const activeSlot =
    profile.roiSlots?.find((s) => s.id === profile.activeRoiSlotId) || profile.roiSlots?.[0];
  const boundsToApply = activeSlot?.bounds || profile.roiBounds;

  return {
    ...settings,
    ocr: {
      ...settings.ocr,
      active_engine: profile.ocrEngine,
      last_ocr_area_mode: profile.roiMode,
      ...(boundsToApply
        ? {
            last_ocr_x: boundsToApply.x,
            last_ocr_y: boundsToApply.y,
            last_ocr_x2: boundsToApply.x2,
            last_ocr_y2: boundsToApply.y2,
          }
        : {}),
    },
    translation: {
      ...settings.translation,
      source_language: profile.sourceLang,
      target_language: profile.targetLang,
      active_provider: profile.translationProvider,
      game_mode: profile.gameMode,
      game_hud_mode: profile.gameHudMode,
      glossary_enabled: profile.glossaryEnabled,
      ...(profile.glossarySnapshot
        ? { glossary_entries: [...profile.glossarySnapshot] }
        : {}),
    },
  };
}

/**
 * Adds or updates a named ROI slot on a profile (max 6 slots, indexed 1..6 for Alt+1..6 hotkeys).
 */
export function upsertProfileRoiSlot(
  profile: GameSceneProfile,
  slot: { id?: string; name: string; bounds: GameProfileRoiBounds }
): GameSceneProfile {
  const existing = profile.roiSlots ? [...profile.roiSlots] : [];
  const trimmedName = slot.name.trim() || `ROI ${existing.length + 1}`;
  const idx = existing.findIndex(
    (s) =>
      (slot.id && s.id === slot.id) ||
      s.name.trim().toLowerCase() === trimmedName.toLowerCase()
  );

  let nextSlots: GameProfileRoiSlot[];
  let activeId: string;

  if (idx >= 0) {
    activeId = existing[idx].id;
    existing[idx] = { ...existing[idx], name: trimmedName, bounds: slot.bounds };
    nextSlots = existing;
  } else {
    activeId = slot.id || `roi-${Date.now()}-${existing.length + 1}`;
    nextSlots = [
      ...existing.slice(0, 5),
      {
        id: activeId,
        name: trimmedName,
        bounds: slot.bounds,
        shortcutIndex: Math.min(6, existing.length + 1),
      },
    ];
  }

  return {
    ...profile,
    roiMode: 'saved',
    roiBounds: slot.bounds,
    roiSlots: nextSlots.map((s, i) => ({ ...s, shortcutIndex: i + 1 })),
    activeRoiSlotId: activeId,
    updatedAt: Date.now(),
  };
}

export function removeProfileRoiSlot(
  profile: GameSceneProfile,
  slotId: string
): GameSceneProfile {
  const remaining = (profile.roiSlots || [])
    .filter((s) => s.id !== slotId)
    .map((s, i) => ({ ...s, shortcutIndex: i + 1 }));
  const nextActive = remaining[0];
  return {
    ...profile,
    roiSlots: remaining.length > 0 ? remaining : undefined,
    activeRoiSlotId: nextActive?.id,
    roiBounds: nextActive?.bounds ?? profile.roiBounds,
    updatedAt: Date.now(),
  };
}

/**
 * Matches the best GameSceneProfile for a foreground OS process name or window title.
 * Exact exe match takes precedence over window-title substring match.
 */
export function matchProfileForWindow(
  profiles: readonly GameSceneProfile[],
  processName: string,
  windowTitle: string
): GameSceneProfile | null {
  const proc = (processName || '').trim().toLowerCase();
  const title = (windowTitle || '').trim().toLowerCase();
  if (!proc && !title) return null;

  let titleFallback: GameSceneProfile | null = null;
  for (const profile of profiles) {
    if (!profile.processMatch?.trim()) continue;
    const patterns = profile.processMatch
      .split(/[,;\n]+/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);

    for (const pat of patterns) {
      if (proc && (proc === pat || proc.replace(/\.exe$/, '') === pat.replace(/\.exe$/, ''))) {
        return profile;
      }
      if (!titleFallback && title && title.includes(pat)) {
        titleFallback = profile;
      }
    }
  }
  return titleFallback;
}

export function upsertGameProfile(
  profiles: readonly GameSceneProfile[],
  profile: GameSceneProfile
): GameSceneProfile[] {
  const idx = profiles.findIndex(
    (p) => p.id === profile.id || p.name.trim().toLowerCase() === profile.name.trim().toLowerCase()
  );
  if (idx >= 0) {
    const next = [...profiles];
    next[idx] = { ...profile, id: profiles[idx].id, builtIn: false };
    return next;
  }
  return [profile, ...profiles];
}

export function deleteGameProfile(
  profiles: readonly GameSceneProfile[],
  id: string
): GameSceneProfile[] {
  return profiles.filter((p) => p.id !== id);
}
