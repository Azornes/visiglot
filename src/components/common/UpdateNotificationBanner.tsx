import React, { useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RotateCw,
  X,
} from 'lucide-react';
import { open as openExternalUrl } from '@tauri-apps/plugin-shell';
import { useTranslation } from '../../i18n';
import type { AppUpdateState } from '../../types';

export interface UpdateNotificationBannerProps {
  updateState: AppUpdateState;
  dismissedVersion?: string;
  applying?: boolean;
  onDownload: () => void;
  onRestart: () => void;
  onLater: (version: string) => void;
}

const RELEASES_TAG_BASE = 'https://github.com/Azornes/visiglot/releases/tag/v';

/**
 * Compact floating notification card shown in the main window when Velopack finds,
 * downloads, prepares, or stages an update. Mirrors RustyFiles' non-intrusive card
 * with progress percentage, "Preparing..." patch state, Restart & update, and Later.
 */
export const UpdateNotificationBanner: React.FC<UpdateNotificationBannerProps> = ({
  updateState,
  dismissedVersion,
  applying = false,
  onDownload,
  onRestart,
  onLater,
}) => {
  const { t } = useTranslation();
  const [hiddenVersion, setHiddenVersion] = useState<string | null>(null);

  const phase = updateState.phase;
  const version = (updateState.latest_version ?? '').trim();
  const isActionablePhase =
    phase === 'available' ||
    phase === 'downloading' ||
    phase === 'preparing' ||
    phase === 'ready';

  if (!isActionablePhase || !version) {
    return null;
  }

  const effectiveDismissed = (dismissedVersion || updateState.dismissed_version || '').trim();
  const isActiveProgress = phase === 'downloading' || phase === 'preparing';

  if (!isActiveProgress && (hiddenVersion === version || effectiveDismissed === version)) {
    return null;
  }

  const pct =
    phase === 'downloading' && typeof updateState.progress === 'number'
      ? Math.max(0, Math.min(100, Math.round(updateState.progress)))
      : null;

  const cleanTag = version.replace(/^v/i, '');
  const releaseUrl = `${RELEASES_TAG_BASE}${encodeURIComponent(cleanTag)}`;

  const title =
    phase === 'ready'
      ? t('updater.bannerReadyTitle', { version: cleanTag })
      : phase === 'preparing'
        ? t('updater.bannerPreparingTitle', { version: cleanTag })
        : phase === 'downloading'
          ? t('updater.bannerDownloadingTitle', { version: cleanTag, percent: pct ?? 0 })
          : t('updater.bannerAvailableTitle', { version: cleanTag });

  const isImportant = Boolean(updateState.important);

  const subtitle =
    isImportant && (phase === 'ready' || phase === 'available')
      ? t('updater.bannerImportantSubtitle')
      : phase === 'ready'
        ? t('updater.bannerReadySubtitle')
        : phase === 'preparing'
          ? t('updater.bannerPreparingSubtitle')
          : phase === 'downloading'
            ? t('updater.bannerDownloadingSubtitle')
            : t('updater.bannerAvailableSubtitle');

  const handleClose = () => {
    setHiddenVersion(version);
  };

  const handleLater = () => {
    setHiddenVersion(version);
    onLater(version);
  };

  return (
    <aside
      data-testid="update-notification-banner"
      data-phase={phase}
      data-important={isImportant ? 'true' : undefined}
      role="status"
      aria-live="polite"
      className={`fixed top-14 end-4 z-50 w-[332px] max-w-[calc(100vw-2rem)] rounded-xl border bg-[var(--panel)] shadow-2xl p-3.5 text-[var(--fg)] ${
        isImportant ? 'border-[var(--c-errored)]' : 'border-[var(--border-strong)]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <div
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)]"
          aria-hidden="true"
        >
          {phase === 'ready' ? (
            <CheckCircle2
              size={16}
              style={{ color: isImportant ? 'var(--c-errored)' : 'var(--c-working)' }}
            />
          ) : isActiveProgress ? (
            <Loader2 size={16} className="animate-spin text-[var(--accent)]" />
          ) : (
            <ArrowUpCircle
              size={16}
              className={isImportant ? undefined : 'text-[var(--accent)]'}
              style={isImportant ? { color: 'var(--c-errored)' } : undefined}
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          {isImportant && (
            <span
              data-testid="update-banner-important-badge"
              className="mb-1 inline-flex items-center rounded border border-[var(--c-errored)] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--c-errored)' }}
            >
              {t('updater.importantBadge')}
            </span>
          )}
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[12.5px] font-semibold leading-snug text-[var(--fg-heading)]">
              {title}
            </h3>
            {!isActiveProgress && (
              <button
                type="button"
                aria-label={t('updater.dismissAria')}
                onClick={handleClose}
                className="rounded p-0.5 text-[var(--fg-dim)] hover:bg-[var(--panel-hover)] hover:text-[var(--fg)] transition-colors cursor-pointer shrink-0"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--fg-dim)]">
            {subtitle}
          </p>

          {isActiveProgress && (
            <div className="mt-2.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control-bg)]">
                {phase === 'preparing' ? (
                  <div className="h-full w-1/2 rounded-full bg-[var(--accent)] animate-pulse" />
                ) : (
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
                    style={{ width: `${pct ?? 5}%` }}
                  />
                )}
              </div>
            </div>
          )}

          {!isActiveProgress && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {phase === 'ready' ? (
                <button
                  type="button"
                  data-testid="update-banner-restart-btn"
                  disabled={applying}
                  onClick={onRestart}
                  className="btn-primary inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 cursor-pointer disabled:opacity-60"
                >
                  {applying ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <RotateCw size={12} />
                  )}
                  <span>{t('updater.restartBtn')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="update-banner-download-btn"
                  onClick={onDownload}
                  className="btn-primary inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 cursor-pointer"
                >
                  <Download size={12} />
                  <span>{t('updater.downloadBtn')}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="update-banner-later-btn"
                onClick={handleLater}
                className="btn-secondary text-[11px] px-2.5 py-1 cursor-pointer"
              >
                {t('updater.laterBtn')}
              </button>

              <a
                href={releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  const inTauri =
                    typeof window !== 'undefined' &&
                    Boolean(
                      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
                    );
                  if (inTauri) {
                    e.preventDefault();
                    void openExternalUrl(releaseUrl).catch(() => {
                      window.open(releaseUrl, '_blank', 'noopener,noreferrer');
                    });
                  }
                }}
                className="inline-flex items-center gap-1 ms-auto text-[10.5px] text-[var(--fg-dim)] hover:text-[var(--accent)] no-underline transition-colors"
              >
                <span>{t('updater.notesLink')}</span>
                <ExternalLink size={10} />
              </a>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
