import React, { useEffect, useRef, useState } from 'react';
import {
  Gamepad2,
  Save,
  Trash2,
  Check,
  X,
  Crop,
  BookOpen,
  Plus,
  MonitorCheck,
  ChevronDown,
} from 'lucide-react';
import type { AppSettings } from '../../types';
import { useTranslation } from '../../i18n';
import {
  createProfileFromSettings,
  deleteGameProfile,
  upsertGameProfile,
  upsertProfileRoiSlot,
  removeProfileRoiSlot,
  type GameProfileRoiSlot,
  type GameSceneProfile,
} from '../../utils/gameProfiles';
import { getOcrDisplayName } from '../../utils/engineCategories';

export interface GameProfilesBarProps {
  settings: AppSettings;
  profiles: GameSceneProfile[];
  activeProfileId: string | null;
  onSelectProfile: (profile: GameSceneProfile) => void;
  onSaveProfiles: (nextProfiles: GameSceneProfile[], newActiveId: string | null) => void;
  onSelectRoiSlot?: (slot: GameProfileRoiSlot) => void;
  autoSwitchEnabled?: boolean;
  onToggleAutoSwitch?: () => void;
  detectedWindowLabel?: string | null;
  variant?: 'bar' | 'header';
}

export const GameProfilesBar: React.FC<GameProfilesBarProps> = React.memo(({
  settings,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSaveProfiles,
  onSelectRoiSlot,
  autoSwitchEnabled = false,
  onToggleAutoSwitch,
  detectedWindowLabel,
  variant = 'bar',
}) => {
  const { t } = useTranslation();
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftProcessMatch, setDraftProcessMatch] = useState('');
  const [includeGlossary, setIncludeGlossary] = useState(true);
  const [showRoiSlotForm, setShowRoiSlotForm] = useState(false);
  const [showRoiPopover, setShowRoiPopover] = useState(false);
  const [draftSlotName, setDraftSlotName] = useState('');
  const headerContainerRef = useRef<HTMLDivElement>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || null;
  const hasCurrentBounds =
    settings.ocr.last_ocr_x2 > settings.ocr.last_ocr_x &&
    settings.ocr.last_ocr_y2 > settings.ocr.last_ocr_y;

  useEffect(() => {
    if (variant !== 'header' || (!showSaveForm && !showRoiPopover)) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        headerContainerRef.current &&
        !headerContainerRef.current.contains(e.target as Node)
      ) {
        setShowSaveForm(false);
        setShowRoiPopover(false);
        setShowRoiSlotForm(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSaveForm(false);
        setShowRoiPopover(false);
        setShowRoiSlotForm(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [variant, showSaveForm, showRoiPopover]);

  const handleSaveCurrent = () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const created = createProfileFromSettings(trimmed, settings, {
      includeGlossarySnapshot: includeGlossary,
      processMatch: draftProcessMatch.trim() || undefined,
      existingRoiSlots: activeProfile?.roiSlots,
      activeRoiSlotId: activeProfile?.activeRoiSlotId,
      fallbackProviders: activeProfile?.fallbackProviders,
      rollingContextEnabled: activeProfile?.rollingContextEnabled,
    });
    const next = upsertGameProfile(profiles, created);
    const saved = next.find(
      (p) => p.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    onSaveProfiles(next, saved?.id ?? created.id);
    setDraftName('');
    setDraftProcessMatch('');
    setShowSaveForm(false);
  };

  const handleDeleteActive = () => {
    if (!activeProfile) return;
    const next = deleteGameProfile(profiles, activeProfile.id);
    onSaveProfiles(next, null);
  };

  const handleSaveRoiSlot = () => {
    if (!activeProfile || !hasCurrentBounds) return;
    const slotLabel =
      draftSlotName.trim() || `ROI ${(activeProfile.roiSlots?.length ?? 0) + 1}`;
    const updatedProfile = upsertProfileRoiSlot(activeProfile, {
      name: slotLabel,
      bounds: {
        x: settings.ocr.last_ocr_x,
        y: settings.ocr.last_ocr_y,
        x2: settings.ocr.last_ocr_x2,
        y2: settings.ocr.last_ocr_y2,
      },
    });
    const next = upsertGameProfile(profiles, updatedProfile);
    onSaveProfiles(next, updatedProfile.id);
    setDraftSlotName('');
    setShowRoiSlotForm(false);
  };

  const handleRemoveRoiSlot = (slotId: string) => {
    if (!activeProfile) return;
    const updatedProfile = removeProfileRoiSlot(activeProfile, slotId);
    const next = upsertGameProfile(profiles, updatedProfile);
    onSaveProfiles(next, updatedProfile.id);
  };

  const roiSlots = activeProfile?.roiSlots || [];

  if (variant === 'header') {
    const activeProfileTooltip = activeProfile
      ? `${activeProfile.name} (${activeProfile.sourceLang.toUpperCase()}→${activeProfile.targetLang.toUpperCase()}, ${getOcrDisplayName(activeProfile.ocrEngine)}, ${activeProfile.translationProvider})`
      : t('ocr.gameProfileSelectPlaceholder');

    return (
      <div
        ref={headerContainerRef}
        data-testid="game-profiles-bar"
        className="relative flex items-center gap-1 min-w-0 max-w-full"
      >
        {/* Compact Profile Selector */}
        <div
          className="relative flex items-center min-w-0"
          title={activeProfileTooltip}
        >
          <Gamepad2
            size={11}
            className={`pointer-events-none absolute start-2 shrink-0 ${
              activeProfile ? 'text-[var(--accent)]' : 'text-[var(--fg-dim)]'
            }`}
          />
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
            className={`ps-6 pe-5 py-0.5 rounded-md border text-[10.5px] outline-none appearance-none cursor-pointer transition max-w-[136px] xl:max-w-[162px] truncate ${
              activeProfile
                ? 'bg-[var(--accent)]/10 border-[var(--accent)]/40 text-[var(--fg-heading)] font-medium'
                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg)] hover:border-[var(--border-strong)]'
            } focus:border-[var(--accent)]`}
          >
            <option value="">{t('ocr.gameProfileSelectPlaceholder')}</option>
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </select>
          <ChevronDown
            size={10}
            className="pointer-events-none absolute end-1.5 text-[var(--fg-dim)]"
          />
        </div>

        {/* Auto-Switch Profile Icon Toggle */}
        {onToggleAutoSwitch && (
          <button
            type="button"
            data-testid="game-profile-autoswitch-toggle"
            aria-pressed={autoSwitchEnabled}
            aria-label={t('ocr.gameProfileAutoSwitchBtn')}
            onClick={onToggleAutoSwitch}
            className={`inline-flex items-center justify-center p-1 rounded border text-[10.5px] transition cursor-pointer shrink-0 ${
              autoSwitchEnabled
                ? 'bg-[var(--accent)]/15 border-[var(--accent)]/45 text-[var(--accent)]'
                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
            }`}
            title={
              autoSwitchEnabled && detectedWindowLabel
                ? `${t('ocr.gameProfileAutoSwitchBtn')}: ${detectedWindowLabel}`
                : t('ocr.gameProfileAutoSwitchTooltip')
            }
          >
            <MonitorCheck size={11} />
          </button>
        )}

        {/* Active Profile ROI Slots Popover Trigger */}
        {activeProfile && (roiSlots.length > 0 || hasCurrentBounds) && (
          <button
            type="button"
            data-testid="game-profile-roi-slots-trigger"
            aria-expanded={showRoiPopover}
            onClick={() => {
              setShowSaveForm(false);
              setShowRoiPopover((prev) => !prev);
            }}
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer shrink-0 ${
              showRoiPopover || roiSlots.length > 0
                ? 'bg-[var(--accent)]/12 border-[var(--accent)]/40 text-[var(--accent)]'
                : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
            title={t('ocr.roiSlotsLabel')}
          >
            <Crop size={10} />
            <span>{roiSlots.length > 0 ? roiSlots.length : 'ROI'}</span>
          </button>
        )}

        {/* Save Current Profile Trigger */}
        <button
          type="button"
          data-testid="game-profile-save-btn"
          aria-expanded={showSaveForm}
          aria-label={t('ocr.gameProfileSaveBtn')}
          onClick={() => {
            setShowRoiPopover(false);
            if (!showSaveForm) {
              setDraftName(activeProfile && !activeProfile.builtIn ? activeProfile.name : '');
              setDraftProcessMatch(activeProfile?.processMatch || '');
            }
            setShowSaveForm((prev) => !prev);
          }}
          className={`inline-flex items-center justify-center p-1 rounded border text-[10.5px] transition cursor-pointer shrink-0 ${
            showSaveForm
              ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
              : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]'
          }`}
          title={t('ocr.gameProfileSaveTooltip')}
        >
          <Save size={11} />
        </button>

        {/* Delete Custom Active Profile */}
        {activeProfile && !activeProfile.builtIn && (
          <button
            type="button"
            data-testid="game-profile-delete-btn"
            onClick={handleDeleteActive}
            className="inline-flex items-center justify-center p-1 rounded border bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-rose-400 hover:border-rose-500/40 transition cursor-pointer shrink-0"
            title={t('ocr.gameProfileDeleteTooltip')}
            aria-label={t('ocr.gameProfileDeleteTooltip')}
          >
            <Trash2 size={11} />
          </button>
        )}

        {/* Save Profile Floating Popover */}
        {showSaveForm && (
          <div
            role="dialog"
            aria-label={t('ocr.gameProfileSaveBtn')}
            className="absolute end-0 top-full mt-2 z-40 w-72 p-3 rounded-lg bg-[var(--panel)] border border-[var(--border-strong)] shadow-xl flex flex-col gap-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fg-heading)]">
                <Gamepad2 size={12} className="text-[var(--accent)]" />
                <span>{t('ocr.gameProfileSaveBtn')}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowSaveForm(false)}
                className="text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer p-0.5 rounded"
                aria-label={t('common.cancel')}
              >
                <X size={12} />
              </button>
            </div>

            {autoSwitchEnabled && detectedWindowLabel && (
              <div
                data-testid="game-profile-detected-window"
                className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-1 rounded truncate"
                title={detectedWindowLabel}
              >
                {detectedWindowLabel}
              </div>
            )}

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
              className="w-full px-2.5 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)]"
              autoFocus
            />

            <input
              type="text"
              data-testid="game-profile-process-input"
              value={draftProcessMatch}
              onChange={(e) => setDraftProcessMatch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveCurrent();
                if (e.key === 'Escape') setShowSaveForm(false);
              }}
              placeholder={t('ocr.gameProfileProcessPlaceholder')}
              title={t('ocr.gameProfileProcessTooltip')}
              className="w-full px-2.5 py-1.5 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] font-mono"
            />

            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeGlossary}
                onChange={(e) => setIncludeGlossary(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('ocr.gameProfileIncludeGlossary')}</span>
            </label>

            <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[var(--border)]/60">
              <button
                type="button"
                onClick={() => setShowSaveForm(false)}
                className="btn-secondary !py-1 !px-2 text-[11px]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                data-testid="game-profile-confirm-save-btn"
                onClick={handleSaveCurrent}
                disabled={!draftName.trim()}
                className="btn-primary !py-1 !px-2.5 text-[11px] disabled:opacity-40"
              >
                <Check size={11} />
                <span>{t('common.save')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Profile Multi-ROI Slots Popover */}
        {showRoiPopover && activeProfile && (roiSlots.length > 0 || hasCurrentBounds) && (
          <div
            data-testid="game-profile-roi-slots"
            role="dialog"
            aria-label={t('ocr.roiSlotsLabel')}
            className="absolute end-0 top-full mt-2 z-40 w-72 p-2.5 rounded-lg bg-[var(--panel)] border border-[var(--border-strong)] shadow-xl flex flex-col gap-2 text-[11px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fg-heading)]">
                <Crop size={11} className="text-[var(--accent)]" />
                <span>{t('ocr.roiSlotsLabel')}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowRoiPopover(false);
                  setShowRoiSlotForm(false);
                }}
                className="text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer p-0.5 rounded"
                aria-label={t('common.cancel')}
              >
                <X size={11} />
              </button>
            </div>

            {/* Active profile summary metadata */}
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--fg-dim)] pb-1.5 border-b border-[var(--border)]/60">
              <span className="font-mono text-[var(--fg)]">
                {activeProfile.sourceLang.toUpperCase()}→{activeProfile.targetLang.toUpperCase()}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[110px]">
                {getOcrDisplayName(activeProfile.ocrEngine)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[90px]">{activeProfile.translationProvider}</span>
              {activeProfile.glossarySnapshot && activeProfile.glossarySnapshot.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className="inline-flex items-center gap-0.5 text-[var(--accent)]"
                    title={t('ocr.gameProfileHasGlossaryTooltip')}
                  >
                    <BookOpen size={9} />
                    {activeProfile.glossarySnapshot.length}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {roiSlots.map((slot, index) => {
                const isSlotActive = activeProfile.activeRoiSlotId === slot.id;
                const hotkeyIdx = slot.shortcutIndex ?? index + 1;
                return (
                  <span
                    key={slot.id}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition ${
                      isSlotActive
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                        : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg)]'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`roi-slot-btn-${hotkeyIdx}`}
                      onClick={() => onSelectRoiSlot?.(slot)}
                      className="inline-flex items-center gap-1 cursor-pointer"
                      title={t('ocr.roiSlotHotkeyTooltip', {
                        hotkey: `Alt+${hotkeyIdx}`,
                        w: Math.abs(slot.bounds.x2 - slot.bounds.x),
                        h: Math.abs(slot.bounds.y2 - slot.bounds.y),
                      })}
                    >
                      <span className="font-mono text-[9.5px] opacity-75">Alt+{hotkeyIdx}</span>
                      <span>{slot.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveRoiSlot(slot.id)}
                      className="text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer"
                      aria-label={t('ocr.roiSlotDeleteAria', { name: slot.name })}
                    >
                      <X size={9} />
                    </button>
                  </span>
                );
              })}

              {hasCurrentBounds && roiSlots.length < 6 && (
                showRoiSlotForm ? (
                  <span className="inline-flex items-center gap-1 w-full pt-1">
                    <input
                      type="text"
                      data-testid="roi-slot-name-input"
                      value={draftSlotName}
                      onChange={(e) => setDraftSlotName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveRoiSlot();
                        if (e.key === 'Escape') setShowRoiSlotForm(false);
                      }}
                      placeholder={t('ocr.roiSlotNamePlaceholder')}
                      className="flex-1 px-2 py-1 rounded bg-[var(--control-bg)] border border-[var(--accent)] outline-none text-[10.5px] text-[var(--fg)]"
                      autoFocus
                    />
                    <button
                      type="button"
                      data-testid="roi-slot-confirm-btn"
                      onClick={handleSaveRoiSlot}
                      className="px-1.5 py-1 rounded bg-[var(--accent)] text-white text-[10px] font-medium cursor-pointer"
                    >
                      <Check size={10} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRoiSlotForm(false)}
                      className="text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer p-0.5"
                    >
                      <X size={10} />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid="roi-slot-add-btn"
                    onClick={() => {
                      setDraftSlotName(`ROI ${roiSlots.length + 1}`);
                      setShowRoiSlotForm(true);
                    }}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-dashed border-[var(--border-strong)] text-[var(--fg-dim)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition cursor-pointer"
                    title={t('ocr.roiSlotAddTooltip')}
                  >
                    <Plus size={10} />
                    <span>{t('ocr.roiSlotAddBtn')}</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="game-profiles-bar"
      className="flex flex-col gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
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

          {onToggleAutoSwitch && (
            <button
              type="button"
              data-testid="game-profile-autoswitch-toggle"
              aria-pressed={autoSwitchEnabled}
              onClick={onToggleAutoSwitch}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] transition cursor-pointer ${
                autoSwitchEnabled
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)]/40 text-[var(--accent)] font-semibold'
                  : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]'
              }`}
              title={t('ocr.gameProfileAutoSwitchTooltip')}
            >
              <MonitorCheck size={11} />
              <span>{t('ocr.gameProfileAutoSwitchBtn')}</span>
            </button>
          )}

          {autoSwitchEnabled && detectedWindowLabel && (
            <span
              data-testid="game-profile-detected-window"
              className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded truncate max-w-[180px]"
              title={detectedWindowLabel}
            >
              {detectedWindowLabel}
            </span>
          )}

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
                className="px-2 py-1 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] w-40"
                autoFocus
              />
              <input
                type="text"
                data-testid="game-profile-process-input"
                value={draftProcessMatch}
                onChange={(e) => setDraftProcessMatch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveCurrent();
                  if (e.key === 'Escape') setShowSaveForm(false);
                }}
                placeholder={t('ocr.gameProfileProcessPlaceholder')}
                title={t('ocr.gameProfileProcessTooltip')}
                className="px-2 py-1 rounded-md bg-[var(--control-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none text-xs text-[var(--fg)] w-36 font-mono"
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
                  setDraftProcessMatch(activeProfile?.processMatch || '');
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

      {/* Multi-ROI Slots Row (Alt+1..6 quick switching) */}
      {activeProfile && (roiSlots.length > 0 || hasCurrentBounds) && (
        <div
          data-testid="game-profile-roi-slots"
          className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border)]/50 text-[10.5px]"
        >
          <span className="inline-flex items-center gap-1 text-[var(--fg-dim)] font-medium">
            <Crop size={10} className="text-[var(--accent)]" />
            <span>{t('ocr.roiSlotsLabel')}</span>
          </span>

          {roiSlots.map((slot, index) => {
            const isSlotActive = activeProfile.activeRoiSlotId === slot.id;
            const hotkeyIdx = slot.shortcutIndex ?? index + 1;
            return (
              <span
                key={slot.id}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition ${
                  isSlotActive
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-semibold'
                    : 'bg-[var(--control-bg)] border-[var(--border)] text-[var(--fg)]'
                }`}
              >
                <button
                  type="button"
                  data-testid={`roi-slot-btn-${hotkeyIdx}`}
                  onClick={() => onSelectRoiSlot?.(slot)}
                  className="inline-flex items-center gap-1 cursor-pointer"
                  title={t('ocr.roiSlotHotkeyTooltip', {
                    hotkey: `Alt+${hotkeyIdx}`,
                    w: Math.abs(slot.bounds.x2 - slot.bounds.x),
                    h: Math.abs(slot.bounds.y2 - slot.bounds.y),
                  })}
                >
                  <span className="font-mono text-[9.5px] opacity-75">Alt+{hotkeyIdx}</span>
                  <span>{slot.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveRoiSlot(slot.id)}
                  className="text-[var(--fg-dim)] hover:text-rose-400 cursor-pointer"
                  aria-label={t('ocr.roiSlotDeleteAria', { name: slot.name })}
                >
                  <X size={9} />
                </button>
              </span>
            );
          })}

          {hasCurrentBounds && roiSlots.length < 6 && (
            showRoiSlotForm ? (
              <span className="inline-flex items-center gap-1">
                <input
                  type="text"
                  data-testid="roi-slot-name-input"
                  value={draftSlotName}
                  onChange={(e) => setDraftSlotName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveRoiSlot();
                    if (e.key === 'Escape') setShowRoiSlotForm(false);
                  }}
                  placeholder={t('ocr.roiSlotNamePlaceholder')}
                  className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--accent)] outline-none text-[10.5px] text-[var(--fg)] w-28"
                  autoFocus
                />
                <button
                  type="button"
                  data-testid="roi-slot-confirm-btn"
                  onClick={handleSaveRoiSlot}
                  className="px-1.5 py-0.5 rounded bg-[var(--accent)] text-white text-[10px] font-medium cursor-pointer"
                >
                  <Check size={10} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowRoiSlotForm(false)}
                  className="text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
                >
                  <X size={10} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                data-testid="roi-slot-add-btn"
                onClick={() => {
                  setDraftSlotName(`ROI ${roiSlots.length + 1}`);
                  setShowRoiSlotForm(true);
                }}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-dashed border-[var(--border-strong)] text-[var(--fg-dim)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition cursor-pointer"
                title={t('ocr.roiSlotAddTooltip')}
              >
                <Plus size={10} />
                <span>{t('ocr.roiSlotAddBtn')}</span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
});
