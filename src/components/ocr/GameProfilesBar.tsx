import React, { useState } from 'react';
import { Gamepad2, Save, Trash2, Check, X, Crop, BookOpen } from 'lucide-react';
import type { AppSettings } from '../../types';
import { useTranslation } from '../../i18n';
import {
  createProfileFromSettings,
  deleteGameProfile,
  upsertGameProfile,
  type GameSceneProfile,
} from '../../utils/gameProfiles';
import { getOcrDisplayName } from '../../utils/engineCategories';

export interface GameProfilesBarProps {
  settings: AppSettings;
  profiles: GameSceneProfile[];
  activeProfileId: string | null;
  onSelectProfile: (profile: GameSceneProfile) => void;
  onSaveProfiles: (nextProfiles: GameSceneProfile[], newActiveId: string | null) => void;
}

export const GameProfilesBar: React.FC<GameProfilesBarProps> = ({
  settings,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSaveProfiles,
}) => {
  const { t } = useTranslation();
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [includeGlossary, setIncludeGlossary] = useState(true);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || null;

  const handleSaveCurrent = () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const created = createProfileFromSettings(trimmed, settings, {
      includeGlossarySnapshot: includeGlossary,
    });
    const next = upsertGameProfile(profiles, created);
    const saved = next.find(
      (p) => p.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    onSaveProfiles(next, saved?.id ?? created.id);
    setDraftName('');
    setShowSaveForm(false);
  };

  const handleDeleteActive = () => {
    if (!activeProfile) return;
    const next = deleteGameProfile(profiles, activeProfile.id);
    onSaveProfiles(next, null);
  };

  return (
    <div
      data-testid="game-profiles-bar"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fg-heading)] shrink-0">
          <Gamepad2 size={13} className="text-[var(--accent)]" />
          <span>{t('ocr.gameProfilesLabel')}</span>
        </span>

        <select
          data-testid="game-profile-selector"
          aria-label={t('ocr.gameProfilesLabel')}
          value={activeProfileId || ''}
          onChange={(e) => {
            const selected = profiles.find((p) => p.id === e.target.value);
            if (selected) {
              onSelectProfile(selected);
            }
          }}
          className="px-2 py-1 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] max-w-[230px]"
        >
          <option value="">{t('ocr.gameProfileSelectPlaceholder')}</option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>

        {activeProfile && (
          <div className="hidden xl:flex items-center gap-1.5 text-[10.5px] text-[var(--fg-dim)]">
            <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] font-mono">
              {activeProfile.sourceLang.toUpperCase()}→{activeProfile.targetLang.toUpperCase()}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] truncate max-w-[120px]">
              {getOcrDisplayName(activeProfile.ocrEngine)}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] truncate max-w-[110px]">
              {activeProfile.translationProvider}
            </span>
            {activeProfile.roiBounds && (
              <span
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--accent)]/12 text-[var(--accent)] border border-[var(--accent)]/25"
                title={t('ocr.gameProfileHasRoiTooltip')}
              >
                <Crop size={10} />
                ROI
              </span>
            )}
            {activeProfile.glossarySnapshot && activeProfile.glossarySnapshot.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--accent)]/12 text-[var(--accent)] border border-[var(--accent)]/25"
                title={t('ocr.gameProfileHasGlossaryTooltip')}
              >
                <BookOpen size={10} />
                {activeProfile.glossarySnapshot.length}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {showSaveForm ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              data-testid="game-profile-name-input"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveCurrent();
                if (e.key === 'Escape') setShowSaveForm(false);
              }}
              placeholder={t('ocr.gameProfileNamePlaceholder')}
              className="px-2 py-1 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] w-44"
              autoFocus
            />
            <label className="inline-flex items-center gap-1 text-[10.5px] text-[var(--fg-dim)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeGlossary}
                onChange={(e) => setIncludeGlossary(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('ocr.gameProfileIncludeGlossary')}</span>
            </label>
            <button
              type="button"
              data-testid="game-profile-confirm-save-btn"
              onClick={handleSaveCurrent}
              disabled={!draftName.trim()}
              className="btn-primary !py-1 !px-2 text-[11px] disabled:opacity-40"
            >
              <Check size={11} />
              <span>{t('common.save')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSaveForm(false)}
              className="btn-secondary !py-1 !px-1.5 text-[11px]"
              aria-label={t('common.cancel')}
            >
              <X size={11} />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              data-testid="game-profile-save-btn"
              onClick={() => {
                setDraftName(activeProfile && !activeProfile.builtIn ? activeProfile.name : '');
                setShowSaveForm(true);
              }}
              className="btn-secondary !py-1 !px-2 text-[11px] inline-flex items-center gap-1"
              title={t('ocr.gameProfileSaveTooltip')}
            >
              <Save size={11} />
              <span>{t('ocr.gameProfileSaveBtn')}</span>
            </button>
            {activeProfile && !activeProfile.builtIn && (
              <button
                type="button"
                data-testid="game-profile-delete-btn"
                onClick={handleDeleteActive}
                className="icon-btn icon-btn-sm icon-btn-danger"
                title={t('ocr.gameProfileDeleteTooltip')}
                aria-label={t('ocr.gameProfileDeleteTooltip')}
              >
                <Trash2 size={12} />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
