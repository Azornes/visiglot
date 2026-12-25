import React, { useState } from 'react';
import { CheckCircle2, FolderSearch, Link2, Loader2, RefreshCw, Scissors, Volume2 } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { api } from '../../api/tauri';
import { useTranslation } from '../../i18n';
import { CopyButton, EmptyState, Modal } from '../../shared-ui';
import type {
  CenterChannelExtractResult,
  DubbingProjectAsset,
  DubbingProjectAssetReport,
  MossFormerStemOutput,
} from '../../types';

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
  const [isSeparating, setIsSeparating] = useState(false);
  const [isSeparatingMedia, setIsSeparatingMedia] = useState(false);
  const [mediaSepModel, setMediaSepModel] = useState<
    | 'dbs-tiger-dnr'
    | 'dbs-bsrnn-dnr'
    | 'bs-roformer-ep368'
    | 'mel-band-roformer'
    | 'dialogue-sidon2'
  >('dbs-tiger-dnr');
  const [separatedStems, setSeparatedStems] = useState<MossFormerStemOutput[]>([]);
  const [separationError, setSeparationError] = useState<string | null>(null);
  const [isExtractingCenter, setIsExtractingCenter] = useState(false);
  const [centerResult, setCenterResult] = useState<CenterChannelExtractResult | null>(null);

  const handleSeparateMediaStems = async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Media', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'mp4', 'mkv', 'mov', 'avi'] }],
    });
    if (typeof selected !== 'string' || !selected.trim()) return;
    setIsSeparatingMedia(true);
    setSeparationError(null);
    setSeparatedStems([]);
    try {
      const stems = await api.separateMediaStemsAudiocpp(selected.trim(), mediaSepModel);
      setSeparatedStems(stems);
    } catch (err) {
      setSeparationError(String(err));
    } finally {
      setIsSeparatingMedia(false);
    }
  };

  const handleExtractCenterChannel = async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Media', extensions: ['mkv', 'mp4', 'mov', 'avi', 'ac3', 'eac3', 'flac', 'wav'] }],
    });
    if (typeof selected !== 'string' || !selected.trim()) return;
    setIsExtractingCenter(true);
    setSeparationError(null);
    setCenterResult(null);
    try {
      const res = await api.extractSurroundCenterChannel(selected.trim());
      setCenterResult(res);
    } catch (err) {
      setSeparationError(String(err));
    } finally {
      setIsExtractingCenter(false);
    }
  };

  const handleSeparateTwoSpeakers = async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a'] }],
    });
    if (typeof selected !== 'string' || !selected.trim()) return;
    setIsSeparating(true);
    setSeparationError(null);
    setSeparatedStems([]);
    try {
      const stems = await api.separateSpeakersWithMossformer2(selected.trim());
      setSeparatedStems(stems);
    } catch (err) {
      setSeparationError(String(err));
    } finally {
      setIsSeparating(false);
    }
  };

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
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <select
            data-testid="dubbing-media-sep-model-select"
            value={mediaSepModel}
            onChange={(e) =>
              setMediaSepModel(
                e.target.value as
                  | 'dbs-tiger-dnr'
                  | 'dbs-bsrnn-dnr'
                  | 'bs-roformer-ep368'
                  | 'mel-band-roformer'
                  | 'dialogue-sidon2'
              )
            }
            className="form-input text-[10.5px] !py-1 !px-1.5 h-[26px]"
          >
            <option value="dbs-tiger-dnr">DBS-TIGER (M&amp;E)</option>
            <option value="dbs-bsrnn-dnr">DBS-BSRNN (M&amp;E)</option>
            <option value="bs-roformer-ep368">BS-RoFormer</option>
            <option value="mel-band-roformer">Mel-Band RoFormer</option>
            <option value="dialogue-sidon2">DialogueSidon2 (2-spk)</option>
          </select>
          <button
            type="button"
            data-testid="dubbing-separate-media-btn"
            disabled={isSeparatingMedia || isSeparating}
            onClick={() => void handleSeparateMediaStems()}
            className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
            title={t('subtitles.separateMediaHint', {
              defaultValue: 'Separate soundtrack into music/SFX/speech or vocal/accompaniment stems via audio.cpp',
            })}
          >
            {isSeparatingMedia ? <Loader2 size={12} className="animate-spin" /> : <Scissors size={12} />}
            <span>
              {t('subtitles.separateMediaBtn', { defaultValue: 'Separate M&E' })}
            </span>
          </button>
          <button
            type="button"
            data-testid="dubbing-separate-speakers-btn"
            disabled={isSeparating || isSeparatingMedia}
            onClick={() => void handleSeparateTwoSpeakers()}
            className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
            title={t('subtitles.separateSpeakersHint', {
              defaultValue: 'Split overlapping 2-speaker clip into separate WAV tracks via MossFormer2 SS 16K',
            })}
          >
            {isSeparating ? <Loader2 size={12} className="animate-spin" /> : <Scissors size={12} />}
            <span>
              {t('subtitles.separateSpeakersBtn', { defaultValue: 'Separate 2 speakers' })}
            </span>
          </button>
          <button
            type="button"
            data-testid="dubbing-extract-center-btn"
            disabled={isExtractingCenter}
            onClick={() => void handleExtractCenterChannel()}
            className="btn-secondary !py-1 !px-2.5 text-[11px] disabled:opacity-45"
            title={t('subtitles.extractCenterHint', {
              defaultValue: 'Extract mono center (FC) dialogue channel from 5.1/7.1 surround media',
            })}
          >
            {isExtractingCenter ? <Loader2 size={12} className="animate-spin" /> : <Volume2 size={12} />}
            <span>
              {t('subtitles.extractCenterBtn', { defaultValue: 'Extract 5.1 FC' })}
            </span>
          </button>
          <button
            type="button"
            onClick={onRefreshReport}
            className="btn-secondary !py-1 !px-2.5 text-[11px]"
          >
            <RefreshCw size={12} />
            <span>{t('common.refresh')}</span>
          </button>
        </div>
      </div>

      {separationError && (
        <div className="rounded-lg border border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 px-2.5 py-1.5 text-[11px] text-[var(--c-errored)]">
          {separationError}
        </div>
      )}
      {centerResult && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/50 p-2 flex items-center justify-between gap-2 text-[10.5px]">
          <span className="font-medium text-[var(--c-working)] shrink-0">
            {centerResult.layout} → FC
          </span>
          <span className="font-mono text-[var(--fg-dim)] truncate flex-1">
            {centerResult.outputPath}
          </span>
          <CopyButton text={centerResult.outputPath} />
        </div>
      )}
      {separatedStems.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--control-bg)]/50 p-2 space-y-1">
          <div className="text-[10.5px] font-semibold text-[var(--fg-heading)]">
            {t('subtitles.separatedStemsHeading', { defaultValue: 'Separated speaker stems' })}
          </div>
          {separatedStems.map((stem) => (
            <div key={stem.path} className="flex items-center justify-between gap-2 text-[10.5px]">
              <span className="font-medium text-[var(--fg)] shrink-0">{stem.name}.wav</span>
              <span className="font-mono text-[var(--fg-dim)] truncate flex-1">{stem.path}</span>
              <CopyButton text={stem.path} />
            </div>
          ))}
        </div>
      )}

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
