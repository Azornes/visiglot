import React from 'react';
import { CheckCircle2, FolderSearch, Link2, RefreshCw } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { useTranslation } from '../../i18n';
import { EmptyState, Modal } from '../../shared-ui';
import type { DubbingProjectAsset, DubbingProjectAssetReport } from '../../types';

interface DubbingAssetsModalProps {
  report: DubbingProjectAssetReport | null;
  onRefreshReport: () => void;
  onRelinkAsset: (asset: DubbingProjectAsset, newPath: string) => void;
  onClose: () => void;
}

export const DubbingAssetsModal: React.FC<DubbingAssetsModalProps> = ({
  report,
  onRefreshReport,
  onRelinkAsset,
  onClose,
}) => {
  const { t } = useTranslation();

  const handleBrowseAndRelink = async (asset: DubbingProjectAsset) => {
    const isSubtitle = asset.kind === 'subtitle-source';
    const isVideo = asset.kind === 'video-source';
    const filters = isSubtitle
      ? [{ name: 'Subtitles', extensions: ['srt', 'ass', 'ssa', 'vtt'] }]
      : isVideo
        ? [{ name: 'Video', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi'] }]
        : [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }];
    const selected = await open({ multiple: false, filters });
    if (typeof selected === 'string' && selected.trim()) {
      onRelinkAsset(asset, selected.trim());
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={t('subtitles.dubbingAssetsTitle')}
      icon={<FolderSearch size={17} className="text-[var(--accent)]" />}
      maxWidth="720px"
      bodyClassName="text-xs space-y-3"
    >
      <div className="flex items-center justify-between gap-2 bg-[var(--panel)] border border-[var(--border)] rounded-lg p-2.5">
        <div className="text-[var(--fg-heading)] font-medium">
          {report
            ? t('subtitles.dubbingAssetsSummary', {
                present: report.presentCount,
                missing: report.missingCount,
              })
            : t('subtitles.dubbingAssetsEmpty')}
        </div>
        <button
          type="button"
          onClick={onRefreshReport}
          className="btn-secondary !py-1 !px-2.5 text-[11px]"
        >
          <RefreshCw size={12} />
          <span>{t('common.refresh')}</span>
        </button>
      </div>

      {!report || report.assets.length === 0 ? (
        <EmptyState
          title={t('subtitles.dubbingAssetsEmpty')}
          description={t('subtitles.dubbingAssetsEmptyDesc')}
        />
      ) : (
        <div className="max-h-[360px] overflow-y-auto border border-[var(--border)] rounded-lg divide-y divide-[var(--border)]/50 bg-[var(--bg)]">
          {report.assets.map((asset, idx) => (
            <div
              key={`${asset.kind}-${asset.path}-${idx}`}
              className="flex items-center justify-between gap-2 px-3 py-2"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[var(--fg-heading)] truncate">
                  {asset.label}
                </div>
                <div className="text-[10.5px] font-mono text-[var(--fg-dim)] truncate">
                  {asset.path}
                </div>
              </div>
              {asset.exists ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--c-working)] shrink-0">
                  <CheckCircle2 size={13} />
                  <span>OK</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleBrowseAndRelink(asset)}
                  className="btn-primary !py-1 !px-2.5 text-[11px] shrink-0"
                >
                  <Link2 size={12} />
                  <span>{t('subtitles.dubbingRelinkAssetBtn')}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
