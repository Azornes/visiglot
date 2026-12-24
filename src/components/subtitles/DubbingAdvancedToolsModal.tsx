import React, { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  FileJson,
  History,
  Layers,
  Scissors,
  Wrench,
} from 'lucide-react';
import { Modal, useClipboard } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import {
  analyzeEarlyRepairCandidates,
  applyRecastSnapshot,
  applySubtitlePassiveResult,
  buildSpeechBlocks,
  buildSubtitlePassivePacket,
  createRecastSnapshot,
  parseDiarizedTranscriptToSpeakers,
  splitSubtitleEntryProportionally,
  type RecastSnapshot,
} from '../../services/dubbingUpgrades';
import type { SubtitleEntry } from '../../types';

export type DubbingToolsTab = 'blocks' | 'repair' | 'recast' | 'dispatch';

export interface DubbingAdvancedToolsModalProps {
  isOpen: boolean;
  entries: SubtitleEntry[];
  targetLanguage: string;
  recastSnapshots: RecastSnapshot[];
  onSaveRecastSnapshot: (snap: RecastSnapshot) => void;
  onUpdateEntries: (nextEntries: SubtitleEntry[]) => void;
  onSynthesizeBlock?: (indices: number[]) => void;
  onJumpToRow: (index: number) => void;
  onSelectRows: (indices: number[]) => void;
  onClose: () => void;
}

export const DubbingAdvancedToolsModal: React.FC<DubbingAdvancedToolsModalProps> = ({
  isOpen,
  entries,
  targetLanguage,
  recastSnapshots,
  onSaveRecastSnapshot,
  onUpdateEntries,
  onSynthesizeBlock,
  onJumpToRow,
  onSelectRows,
  onClose,
}) => {
  const { t } = useTranslation();
  const { copy, isCopied } = useClipboard();

  const [tab, setTab] = useState<DubbingToolsTab>('blocks');
  const [maxGapMs, setMaxGapMs] = useState(700);
  const [maxChars, setMaxChars] = useState(360);
  const [minShortfallMs, setMinShortfallMs] = useState(1000);
  const [minShortfallPct, setMinShortfallPct] = useState(20);
  const [dispatchTask, setDispatchTask] = useState<'translate' | 'correct' | 'tts_optimize'>('translate');
  const [dispatchInput, setDispatchInput] = useState('');
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);
  const [dispatchErr, setDispatchErr] = useState<string | null>(null);
  const [baselineSnapshot, setBaselineSnapshot] = useState<SubtitleEntry[] | null>(null);
  const [diarizedInput, setDiarizedInput] = useState('');

  const speechBlocks = useMemo(
    () => buildSpeechBlocks(entries, { maxGapMs, maxChars, sameSpeakerOnly: true }),
    [entries, maxGapMs, maxChars]
  );

  const repairCandidates = useMemo(
    () => analyzeEarlyRepairCandidates(entries, { minShortfallMs, minShortfallPct }),
    [entries, minShortfallMs, minShortfallPct]
  );

  const tabs: Array<{ id: DubbingToolsTab; icon: React.ReactNode; label: string }> = [
    {
      id: 'blocks',
      icon: <Layers size={13} />,
      label: t('subtitles.advTools.tabBlocks', { defaultValue: 'Speech Blocks' }),
    },
    {
      id: 'repair',
      icon: <Scissors size={13} />,
      label: t('subtitles.advTools.tabRepair', { defaultValue: 'Early Repair' }),
    },
    {
      id: 'recast',
      icon: <History size={13} />,
      label: t('subtitles.advTools.tabRecast', { defaultValue: 'Recast History' }),
    },
    {
      id: 'dispatch',
      icon: <FileJson size={13} />,
      label: t('subtitles.advTools.tabDispatch', { defaultValue: 'AI Dispatch' }),
    },
  ];

  const handleCopyDispatch = () => {
    const packet = buildSubtitlePassivePacket(entries, dispatchTask, targetLanguage || 'pl');
    void copy(JSON.stringify(packet, null, 2), 'sub-dispatch-packet');
  };

  const handleApplyDispatch = () => {
    setDispatchErr(null);
    setDispatchMsg(null);
    try {
      const { updated, appliedCount } = applySubtitlePassiveResult(entries, dispatchInput);
      onUpdateEntries(updated);
      setDispatchMsg(
        t('subtitles.advTools.dispatchApplied', {
          count: appliedCount,
          defaultValue: 'Applied {{count}} subtitle update(s).',
        })
      );
    } catch (err) {
      setDispatchErr(String(err));
    }
  };

  const handleCaptureBaseline = () => {
    setBaselineSnapshot(entries.map((e) => ({ ...e })));
  };

  const handleCommitRecastSnapshot = () => {
    if (!baselineSnapshot) return;
    const snap = createRecastSnapshot('All speakers', baselineSnapshot, entries);
    onSaveRecastSnapshot(snap);
    setBaselineSnapshot(null);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('subtitles.advTools.modalTitle', { defaultValue: 'Dubbing Studio Tools' })}
      icon={<Wrench size={16} className="text-[var(--accent)]" />}
      maxWidth="max-w-3xl"
    >
      <div className="flex flex-col gap-3" data-testid="dubbing-advanced-tools-modal">
        <div className="inline-flex flex-wrap rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 self-start">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`dubbing-adv-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                tab === item.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg,#fff)]'
                  : 'text-[var(--fg-dim)] hover:text-[var(--fg-heading)]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {tab === 'blocks' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--fg-dim)]">
              <label className="flex items-center gap-1.5">
                <span>{t('subtitles.advTools.maxGapMs', { defaultValue: 'Max gap (ms):' })}</span>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={100}
                  value={maxGapMs}
                  onChange={(e) => setMaxGapMs(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span>{t('subtitles.advTools.maxChars', { defaultValue: 'Max chars:' })}</span>
                <input
                  type="number"
                  min={60}
                  max={1200}
                  step={20}
                  value={maxChars}
                  onChange={(e) => setMaxChars(Math.max(60, Number(e.target.value) || 360))}
                  className="w-20 h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] tabular-nums"
                />
              </label>
              <span className="ms-auto tabular-nums text-[var(--fg)]">
                {t('subtitles.advTools.blockCountSummary', {
                  blocks: speechBlocks.length,
                  cues: entries.length,
                  defaultValue: '{{blocks}} synthesis blocks from {{cues}} cues',
                })}
              </span>
            </div>

            <div className="max-h-[300px] overflow-y-auto flex flex-col gap-1.5 pe-1">
              {speechBlocks.map((b) => (
                <div
                  key={b.id}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 flex flex-col gap-1 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--fg-dim)]">
                    <span className="font-semibold text-[var(--fg-heading)]">
                      {b.speaker || t('subtitles.advTools.defaultSpeaker', { defaultValue: 'Default' })}
                    </span>
                    <span className="tabular-nums">
                      #{b.entryIndices.join(', #')} · {b.combinedText.length} ch
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectRows(b.entryIndices);
                          onJumpToRow(b.entryIndices[0]);
                          onClose();
                        }}
                        className="text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        {t('subtitles.advTools.selectBlock', { defaultValue: 'Select' })}
                      </button>
                      {onSynthesizeBlock && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRows(b.entryIndices);
                            onSynthesizeBlock(b.entryIndices);
                            onClose();
                          }}
                          className="text-[var(--c-working)] hover:underline font-medium cursor-pointer"
                        >
                          {t('subtitles.advTools.synthesizeBlock', { defaultValue: 'Synthesize' })}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[var(--fg)] leading-relaxed">{b.combinedText}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'repair' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--fg-dim)]">
              <label className="flex items-center gap-1.5">
                <span>{t('subtitles.advTools.minShortfallMs', { defaultValue: 'Min shortfall (ms):' })}</span>
                <input
                  type="number"
                  min={200}
                  max={10000}
                  step={100}
                  value={minShortfallMs}
                  onChange={(e) => setMinShortfallMs(Math.max(200, Number(e.target.value) || 1000))}
                  className="w-20 h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span>{t('subtitles.advTools.minShortfallPct', { defaultValue: 'Min %:' })}</span>
                <input
                  type="number"
                  min={5}
                  max={90}
                  step={5}
                  value={minShortfallPct}
                  onChange={(e) => setMinShortfallPct(Math.max(5, Number(e.target.value) || 20))}
                  className="w-16 h-7 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11px] tabular-nums"
                />
              </label>
              <span className="ms-auto tabular-nums text-[var(--fg)]">
                {t('subtitles.advTools.repairCandidatesCount', {
                  count: repairCandidates.length,
                  defaultValue: '{{count}} candidate(s)',
                })}
              </span>
            </div>

            {repairCandidates.length === 0 ? (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] py-8 px-4 text-center text-[11.5px] text-[var(--fg-dim)]">
                {t('subtitles.advTools.noRepairCandidates', {
                  defaultValue: 'No multi-cue speech blocks currently finish significantly ahead of their window.',
                })}
              </div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto flex flex-col gap-1.5 pe-1">
                {repairCandidates.map((c) => (
                  <div
                    key={c.blockId}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-semibold text-[var(--fg-heading)]">
                        #{c.entryIndices.join(', #')} — {c.reason}
                      </span>
                      <span className="text-[10.5px] text-[var(--fg-dim)]">
                        {t('subtitles.advTools.proposedSplit', {
                          index: c.proposedSplitAfterEntryIndex,
                          defaultValue: 'Recommended split after row #{{index}}',
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectRows(c.entryIndices);
                          onJumpToRow(c.proposedSplitAfterEntryIndex);
                          onClose();
                        }}
                        className="h-7 px-2.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] cursor-pointer"
                      >
                        {t('subtitles.advTools.jumpToSplit', { defaultValue: 'Inspect' })}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = splitSubtitleEntryProportionally(
                            entries,
                            c.proposedSplitAfterEntryIndex
                          );
                          onUpdateEntries(next);
                        }}
                        className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] font-semibold cursor-pointer"
                      >
                        {t('subtitles.advTools.splitNow', { defaultValue: 'Split row' })}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'recast' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCaptureBaseline}
                className="h-7 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] flex items-center gap-1.5 cursor-pointer"
              >
                <Camera size={12} />
                <span>
                  {t('subtitles.advTools.captureBaseline', {
                    defaultValue: 'Save Before snapshot',
                  })}
                </span>
              </button>
              <button
                type="button"
                disabled={!baselineSnapshot}
                onClick={handleCommitRecastSnapshot}
                className="h-7 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                {t('subtitles.advTools.recordAfterDiff', {
                  defaultValue: 'Record After diff',
                })}
              </button>
            </div>

            {recastSnapshots.length === 0 ? (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] py-8 px-4 text-center text-[11.5px] text-[var(--fg-dim)]">
                {t('subtitles.advTools.noRecastSnapshots', {
                  defaultValue: 'Save a Before snapshot before regenerating voices to compare and undo takes non-destructively.',
                })}
              </div>
            ) : (
              <div className="max-h-[260px] overflow-y-auto flex flex-col gap-1.5 pe-1">
                {recastSnapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--fg-heading)]">
                        {snap.speaker} · {Object.keys(snap.beforeTakes).length} / {Object.keys(snap.afterTakes).length} takes
                      </span>
                      <span className="text-[10.5px] text-[var(--fg-dim)]">
                        {new Date(snap.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateEntries(applyRecastSnapshot(entries, snap, 'before'))}
                        className="h-7 px-2.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] cursor-pointer"
                      >
                        {t('subtitles.advTools.restoreBefore', { defaultValue: 'Restore Before' })}
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateEntries(applyRecastSnapshot(entries, snap, 'after'))}
                        className="h-7 px-2.5 rounded border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] cursor-pointer"
                      >
                        {t('subtitles.advTools.applyAfter', { defaultValue: 'Apply After' })}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'dispatch' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={dispatchTask}
                onChange={(e) => setDispatchTask(e.target.value as 'translate' | 'correct' | 'tts_optimize')}
                className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[11.5px]"
              >
                <option value="translate">
                  {t('subtitles.advTools.taskTranslate', { defaultValue: 'Translate' })}
                </option>
                <option value="correct">
                  {t('subtitles.advTools.taskCorrect', { defaultValue: 'Correct' })}
                </option>
                <option value="tts_optimize">
                  {t('subtitles.advTools.taskOptimize', { defaultValue: 'TTS Optimize' })}
                </option>
              </select>
              <button
                type="button"
                onClick={handleCopyDispatch}
                className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11.5px] flex items-center gap-1.5 cursor-pointer"
              >
                {isCopied('sub-dispatch-packet') ? <Check size={12} /> : <Copy size={12} />}
                <span>{t('subtitles.advTools.copyPacket', { defaultValue: 'Copy JSON packet' })}</span>
              </button>
            </div>
            <textarea
              value={dispatchInput}
              onChange={(e) => setDispatchInput(e.target.value)}
              rows={6}
              placeholder='[{"index":0,"translatedText":"..."}]'
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-[11px] text-[var(--fg)]"
            />
            {dispatchErr && (
              <div className="rounded-lg border border-[var(--c-errored)]/60 bg-[var(--c-errored)]/10 px-2.5 py-1.5 text-[11px] text-[var(--c-errored)]">
                {dispatchErr}
              </div>
            )}
            {dispatchMsg && (
              <div className="rounded-lg border border-[var(--c-working)]/60 bg-[var(--c-working)]/10 px-2.5 py-1.5 text-[11px] text-[var(--c-working)]">
                {dispatchMsg}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!dispatchInput.trim()}
                onClick={handleApplyDispatch}
                className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[11.5px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                {t('subtitles.advTools.applyJson', { defaultValue: 'Apply JSON updates' })}
              </button>
            </div>

            <div className="border-t border-[var(--border)] pt-2.5 flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-[var(--fg-dim)]">
                {t('subtitles.advTools.diarizeApplyLabel', {
                  defaultValue: 'Apply MOSS diarized speaker tags ("[SPEAKER_00] text" per line):',
                })}
              </span>
              <textarea
                value={diarizedInput}
                onChange={(e) => setDiarizedInput(e.target.value)}
                rows={3}
                placeholder="[SPEAKER_00] Hello!\n[SPEAKER_01] Hi there!"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--fg)]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!diarizedInput.trim()}
                  onClick={() => {
                    const parsed = parseDiarizedTranscriptToSpeakers(diarizedInput);
                    const updated = entries.map((entry, i) => {
                      const d = parsed[i];
                      if (!d?.speaker) return entry;
                      return { ...entry, speaker: d.speaker };
                    });
                    const count = parsed.filter((d, i) => Boolean(d.speaker && i < entries.length)).length;
                    onUpdateEntries(updated);
                    setDispatchMsg(
                      t('subtitles.advTools.diarizeApplied', {
                        count,
                        defaultValue: 'Assigned speaker tags to {{count}} row(s).',
                      })
                    );
                  }}
                  className="h-7 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[11px] disabled:opacity-45 cursor-pointer"
                >
                  {t('subtitles.advTools.applyDiarization', { defaultValue: 'Apply speaker tags' })}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
