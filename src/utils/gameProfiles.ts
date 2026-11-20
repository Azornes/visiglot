import type { AppSettings, GlossaryEntry } from '../types/index.ts';

export interface GameProfileRoiBounds {
  x: number;
  y: number;
  x2: number;
  y2: number;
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
  gameMode: boolean;
  gameHudMode: 'floating' | 'inplace';
  glossaryEnabled: boolean;
  glossarySnapshot?: GlossaryEntry[];
  builtIn?: boolean;
  updatedAt: number;
}

const STORAGE_KEY = 'visiglot_game_profiles_v1';
const ACTIVE_PROFILE_KEY = 'visiglot_active_game_profile_v1';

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
    gameMode: true,
    gameHudMode: 'inplace',
    glossaryEnabled: true,
    builtIn: true,
    updatedAt: 0,
  },
];

function sanitizeProfile(raw: unknown): GameSceneProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '';
  if (!id || !name) return null;

  const roiMode =
    obj.roiMode === 'off' || obj.roiMode === 'on' || obj.roiMode === 'saved'
      ? obj.roiMode
      : 'on';

  let roiBounds: GameProfileRoiBounds | undefined;
  if (obj.roiBounds && typeof obj.roiBounds === 'object' && !Array.isArray(obj.roiBounds)) {
    const b = obj.roiBounds as Record<string, unknown>;
    const x = Number(b.x);
    const y = Number(b.y);
    const x2 = Number(b.x2);
    const y2 = Number(b.y2);
    if ([x, y, x2, y2].every((v) => Number.isFinite(v))) {
      roiBounds = { x, y, x2, y2 };
    }
  }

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
      .map(sanitizeProfile)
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

export function createProfileFromSettings(
  name: string,
  settings: AppSettings,
  options: { includeGlossarySnapshot?: boolean; id?: string } = {}
): GameSceneProfile {
  const trimmedName = name.trim() || 'Custom Profile';
  const hasSavedBounds =
    settings.ocr.last_ocr_x2 > settings.ocr.last_ocr_x &&
    settings.ocr.last_ocr_y2 > settings.ocr.last_ocr_y;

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
    roiBounds: hasSavedBounds
      ? {
          x: settings.ocr.last_ocr_x,
          y: settings.ocr.last_ocr_y,
          x2: settings.ocr.last_ocr_x2,
          y2: settings.ocr.last_ocr_y2,
        }
      : undefined,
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

export function applyProfileToSettings(
  settings: AppSettings,
  profile: GameSceneProfile
): AppSettings {
  return {
    ...settings,
    ocr: {
      ...settings.ocr,
      active_engine: profile.ocrEngine,
      last_ocr_area_mode: profile.roiMode,
      ...(profile.roiBounds
        ? {
            last_ocr_x: profile.roiBounds.x,
            last_ocr_y: profile.roiBounds.y,
            last_ocr_x2: profile.roiBounds.x2,
            last_ocr_y2: profile.roiBounds.y2,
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
