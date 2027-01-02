import React, { useMemo, useRef, useState } from 'react';
import { Download, EyeOff, Loader2, Play, ShieldAlert, ShieldCheck, Square, Trophy, Volume2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { downloadTextFile } from '../../shared-ui';
import { PL_BENCHMARK_SENTENCE } from '../../services/polishTtsBenchmarkData';
import sharedCatalog from '../../../catalog.json';
import { classifyModelLicense } from '../../utils/modelCenter';

interface CatalogTtsEntry {
  value: string;
  label?: string;
  description?: string;
  license?: string | null;
  estimatedVramGb?: number;
  estimatedSizeBytes?: number;
  languages?: string[];
}

interface LocalRunResult {
  status: 'ok' | 'unavailable' | 'error';
  wallMs?: number;
  durationSec?: number;
  rtf?: number;
  snrDb?: number | null;
  lufs?: number | null;
  acousticScore?: number | null;
  audioFile?: string | null;
  asrSimilarity?: number | null;
  asrError?: string | null;
  message?: string;
}

interface BlindCandidate {
  label: string;
  modelId: string;
  audioFile: string;
}

interface BlindVoteRecord {
  timestamp: string;
  winnerModelId: string;
  candidates: string[];
}

const TARGET_PL_TTS_IDS = [
  'openbmb/VoxCPM2',
  'zonos3-mini',
  'kugelaudio-0-open',
  'moss-tts-local-v1.5',
  'chatterbox',
  'omnivoice',
  'drama-3',
] as const;

const PL_TTS_NOTE_KEYS: Record<string, string> = {
  'openbmb/VoxCPM2': 'voxcpm2',
  'zonos3-mini': 'zonos3Mini',
  'kugelaudio-0-open': 'kugelaudio0Open',
  'moss-tts-local-v1.5': 'mossTtsLocalV15',
  chatterbox: 'chatterbox',
  omnivoice: 'omnivoice',
  'drama-3': 'drama3',
};

export interface PolishTtsCatalogCardProps {
  onOpenVoicesArena?: () => void;
}

export const PolishTtsCatalogCard: React.FC<PolishTtsCatalogCardProps> = ({
  onOpenVoicesArena,
}) => {
  const { t } = useTranslation();
  const [running, setRunning] = useState(false);
  const [verifyWithWhisper, setVerifyWithWhisper] = useState(false);
  const [results, setResults] = useState<Record<string, LocalRunResult>>({});
  const [blindRound, setBlindRound] = useState<BlindCandidate[] | null>(null);
  const [blindRevealed, setBlindRevealed] = useState(false);
  const [blindWinner, setBlindWinner] = useState<string | null>(null);
  const [blindVotes, setBlindVotes] = useState<BlindVoteRecord[]>([]);
  const [playingLabel, setPlayingLabel] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingLabel(null);
  };

  const playableIds = useMemo(
    () =>
      Object.entries(results)
        .filter(([, r]) => r.status === 'ok' && Boolean(r.audioFile))
        .map(([id]) => id),
    [results]
  );

  const handleStartBlindRound = () => {
    stopPreview();
    const pool = playableIds.map((modelId) => ({
      modelId,
      audioFile: results[modelId].audioFile as string,
    }));
    // Fisher-Yates shuffle so listener cannot guess engine order.
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    setBlindRound(
      pool.map((item, idx) => ({
        label: `Sample ${letters[idx] ?? idx + 1}`,
        modelId: item.modelId,
        audioFile: item.audioFile,
      }))
    );
    setBlindRevealed(false);
    setBlindWinner(null);
  };

  const handlePlayBlindSample = async (cand: BlindCandidate) => {
    if (playingLabel === cand.label) {
      stopPreview();
      return;
    }
    stopPreview();
    try {
      const dataUrl = await api.readDubbingAudioDataUrl(cand.audioFile);
      const audio = new Audio(dataUrl);
      audioRef.current = audio;
      setPlayingLabel(cand.label);
      audio.onended = () => setPlayingLabel(null);
      audio.onerror = () => setPlayingLabel(null);
      await audio.play();
    } catch {
      setPlayingLabel(null);
    }
  };

  const handleVoteBlind = (cand: BlindCandidate) => {
    if (!blindRound || blindRevealed) return;
    setBlindWinner(cand.modelId);
    setBlindRevealed(true);
    setBlindVotes((prev) => [
      {
        timestamp: new Date().toISOString(),
        winnerModelId: cand.modelId,
        candidates: blindRound.map((c) => c.modelId),
      },
      ...prev,
    ]);
  };

  const entries = useMemo(() => {
    const models = (sharedCatalog as unknown as { models?: Record<string, CatalogTtsEntry[]> }).models ?? {};
    const pool = [...(models.voxcpm ?? []), ...(models.audiocpp ?? [])];
    const rows: Array<{
      id: string;
      backend: string;
      label: string;
      license: string;
      tier: ReturnType<typeof classifyModelLicense>;
      vramGb: number | null;
      sizeGb: number | null;
      notes: string;
    }> = [];
    for (const id of TARGET_PL_TTS_IDS) {
      const found = pool.find((m) => m.value === id);
      if (!found) continue;
      const lic = found.license ?? 'unknown';
      rows.push({
        id: found.value,
        backend: found.value === 'openbmb/VoxCPM2' ? 'voxcpm' : 'audiocpp',
        label: (found.label ?? found.value).split('—')[0].trim(),
        license: lic,
        tier: classifyModelLicense(lic),
        vramGb: typeof found.estimatedVramGb === 'number' ? found.estimatedVramGb : null,
        sizeGb:
          typeof found.estimatedSizeBytes === 'number'
            ? Number((found.estimatedSizeBytes / 1_000_000_000).toFixed(2))
            : null,
        notes: found.description ?? '',
      });
    }
    return rows;
  }, []);

  const handleRunLocalBenchmark = async () => {
    setRunning(true);
    setResults({});
    for (const row of entries) {
      const t0 = performance.now();
      try {
        const res = await api.generateAudiobookSegmentAudio({
          projectId: 'benchmark-pl-tts',
          chapterId: 'probe',
          segment: {
            id: `bench-${row.id.replace(/[^a-z0-9]+/gi, '-')}`,
            index: 0,
            text: PL_BENCHMARK_SENTENCE,
            spokenTextOverride: PL_BENCHMARK_SENTENCE,
            pauseAfterMs: 0,
            audioQualityIssues: [],
            status: 'pending',
            takes: [],
          },
          language: 'pl',
          voice: 'default',
          model: row.id,
          backend: row.backend,
          cleanTextForSpeech: true,
          normalizePolishText: true,
          trimAudioSilence: true,
          forceRegenerate: true,
          speakerSettings: null,
          ttsOptions: null,
          pronunciationRules: [],
        });
        const wallMs = Math.round(performance.now() - t0);
        const dur = typeof res.audioDuration === 'number' && res.audioDuration > 0 ? res.audioDuration : undefined;
        let asrSimilarity: number | null = null;
        let asrError: string | null = null;
        if (verifyWithWhisper && res.audioFile) {
          try {
            const verifyRes = await api.verifyAudioWithWhisper({
              audioPath: res.audioFile,
              expectedText: PL_BENCHMARK_SENTENCE,
              neighborTexts: [],
              asrBackend: 'whisper',
              modelPath: 'small',
              language: 'pl',
              useGpu: true,
              gpuDevice: null,
              transcriptionMode: 'verbatim',
              whisperComputeType: 'auto',
              whisperVadFilter: true,
              whisperInitialPrompt: null,
              autoReleaseModels: true,
            });
            asrSimilarity = verifyRes.similarity;
          } catch (asrErr) {
            asrError = String(asrErr).slice(0, 120);
          }
        }
        setResults((prev) => ({
          ...prev,
          [row.id]: {
            status: 'ok',
            wallMs,
            durationSec: dur,
            rtf: dur ? Number(((wallMs / 1000) / dur).toFixed(2)) : undefined,
            snrDb: res.audioSnrDb ?? null,
            lufs: res.audioLufs ?? null,
            acousticScore: res.audioAcousticScore ?? null,
            audioFile: res.audioFile ?? null,
            asrSimilarity,
            asrError,
          },
        }));
      } catch (err) {
        const msg = String(err);
        const notInstalled =
          /not found|missing|not installed|download/i.test(msg);
        setResults((prev) => ({
          ...prev,
          [row.id]: {
            status: notInstalled ? 'unavailable' : 'error',
            message: msg.slice(0, 120),
          },
        }));
      }
    }
    setRunning(false);
  };

  const hasMeasuredResults = Object.keys(results).length > 0;

  const handleExportJson = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      language: 'pl',
      verifyWithWhisper,
      models: entries.map((row) => {
        const r = results[row.id];
        return {
          id: row.id,
          label: row.label,
          backend: row.backend,
          license: row.license,
          estimatedVramGb: row.vramGb,
          estimatedDiskGb: row.sizeGb,
          status: r?.status ?? 'not_run',
          wallMs: r?.wallMs ?? null,
          durationSec: r?.durationSec ?? null,
          rtf: r?.rtf ?? null,
          snrDb: r?.snrDb ?? null,
          lufs: r?.lufs ?? null,
          dspQualityScore: r?.acousticScore ?? null,
          asrSimilarity: r?.asrSimilarity ?? null,
          asrError: r?.asrError ?? null,
          message: r?.message ?? null,
        };
      }),
      blindVotes,
    };
    downloadTextFile(
      JSON.stringify(payload, null, 2),
      `visiglot-polish-tts-benchmark-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
  };

  if (entries.length === 0) return null;

  return (
    <section
      data-testid="polish-tts-catalog-card"
      className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 space-y-3"
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <Volume2 size={15} className="text-[var(--accent)] shrink-0" />
              <h3 className="text-[13px] font-semibold text-[var(--fg-heading)]">
                {t('benchmarks.polishTts.title', {
                  defaultValue: 'Polish Local TTS Reference (Catalog Specs)',
                })}
              </h3>
            </div>
            <p className="text-[11px] text-[var(--fg-dim)]">
              {t('benchmarks.polishTts.subtitle', {
                defaultValue: 'Verified license, VRAM and disk estimates from catalog.json (no synthetic Elo scores)',
              })}
            </p>
          </div>
          {onOpenVoicesArena && (
            <button
              type="button"
              data-testid="polish-tts-open-arena-btn"
              onClick={onOpenVoicesArena}
              className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Volume2 size={12} />
              <span>
                {t('benchmarks.polishTts.openArenaBtn', {
                  defaultValue: 'Voices & LoRA Arena',
                })}
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]/50">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-dim)] cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="polish-tts-verify-whisper-toggle"
              checked={verifyWithWhisper}
              disabled={running}
              onChange={(e) => setVerifyWithWhisper(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>
              {t('benchmarks.polishTts.verifyWhisperLabel', {
                defaultValue: 'Verify with Whisper',
              })}
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="polish-tts-blind-ab-btn"
              disabled={running || playableIds.length < 2}
              onClick={handleStartBlindRound}
              className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <EyeOff size={12} />
              <span>
                {t('benchmarks.polishTts.blindAbBtn', { defaultValue: 'Blind A/B test' })}
              </span>
            </button>
            <button
              type="button"
              data-testid="polish-tts-export-json-btn"
              disabled={!hasMeasuredResults}
              onClick={handleExportJson}
              className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Download size={12} />
              <span>
                {t('benchmarks.polishTts.exportJsonBtn', { defaultValue: 'Export JSON' })}
              </span>
            </button>
            <button
              type="button"
              data-testid="polish-tts-run-benchmark-btn"
              disabled={running}
              onClick={() => void handleRunLocalBenchmark()}
              className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
              <span>
                {t('benchmarks.polishTts.runBtn', { defaultValue: 'Run local PL test' })}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--border)]/60">
        <table className="w-full text-[11.5px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--control-bg)]/45 text-[10px] uppercase tracking-wider text-[var(--fg-dim)] text-start">
              <th className="py-2 ps-3 pe-3 font-medium text-start w-[160px] whitespace-nowrap">{t('benchmarks.polishTts.colModel', { defaultValue: 'Model' })}</th>
              <th className="py-2 px-3 font-medium text-start w-[210px] whitespace-nowrap">{t('benchmarks.polishTts.colLicense', { defaultValue: 'License' })}</th>
              <th className="py-2 px-3 font-medium text-end w-[96px] whitespace-nowrap">{t('benchmarks.polishTts.colVram', { defaultValue: 'Est. VRAM' })}</th>
              <th className="py-2 px-3 font-medium text-end w-[88px] whitespace-nowrap">{t('benchmarks.polishTts.colSize', { defaultValue: 'Disk' })}</th>
              {hasMeasuredResults && (
                <th className="py-2 px-3 font-medium text-start whitespace-nowrap">{t('benchmarks.polishTts.colMeasured', { defaultValue: 'Measured' })}</th>
              )}
              <th className="py-2 ps-4 pe-3 font-medium text-start">{t('benchmarks.polishTts.colNotes', { defaultValue: 'Notes' })}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((row) => {
              const r = results[row.id];
              return (
                <tr
                  key={row.id}
                  className="border-b border-[var(--border)]/50 last:border-b-0 hover:bg-[var(--panel-hover)]/40"
                >
                  <td className="py-2 ps-3 pe-3 font-semibold text-[var(--fg-heading)] whitespace-nowrap">{row.label}</td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <span
                      title={row.license}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                        row.tier === 'commercial-safe'
                          ? 'border-[var(--border)] bg-[var(--control-bg)] text-[var(--fg-dim)]'
                          : row.tier === 'non-commercial'
                            ? 'border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 text-[var(--c-errored)]'
                            : 'border-[var(--c-awaiting_permission)]/50 bg-[var(--c-awaiting_permission)]/10 text-[var(--c-awaiting_permission)]'
                      }`}
                    >
                      {row.tier === 'commercial-safe' ? <ShieldCheck size={10} /> : <ShieldAlert size={10} />}
                      <span>
                        {row.license.length > 28 && /community/i.test(row.license)
                          ? 'Community (<$500k/yr)'
                          : row.license}
                      </span>
                    </span>
                  </td>
                  <td className="py-2 px-3 text-end font-mono tabular-nums text-[var(--fg)] whitespace-nowrap">
                    <bdi dir="ltr">{row.vramGb !== null ? `${row.vramGb.toFixed(1)} GB` : '—'}</bdi>
                  </td>
                  <td className="py-2 px-3 text-end font-mono tabular-nums text-[var(--fg-dim)] whitespace-nowrap">
                    <bdi dir="ltr">{row.sizeGb !== null ? `${row.sizeGb.toFixed(2)} GB` : '—'}</bdi>
                  </td>
                  {hasMeasuredResults && (
                    <td className="py-2 px-3 whitespace-nowrap font-mono text-[10.5px]">
                      {!r ? (
                        <span className="text-[var(--fg-dim)]">—</span>
                      ) : r.status === 'ok' ? (
                        <span className="text-[var(--c-new)] tabular-nums">
                          {r.wallMs}ms{r.rtf !== undefined ? ` · RTF ${r.rtf}` : ''}
                          {typeof r.snrDb === 'number' ? ` · SNR ${Math.round(r.snrDb)}dB` : ''}
                          {typeof r.acousticScore === 'number' ? ` · DSP ${r.acousticScore.toFixed(1)}/5` : ''}
                          {typeof r.asrSimilarity === 'number'
                            ? ` · ASR ${Math.round(r.asrSimilarity * 100)}% (WER ${Math.round((1 - r.asrSimilarity) * 100)}%)`
                            : ''}
                        </span>
                      ) : r.status === 'unavailable' ? (
                        <span className="text-[var(--fg-dim)]" title={r.message}>
                          {t('benchmarks.polishTts.notInstalled', { defaultValue: 'Not installed' })}
                        </span>
                      ) : (
                        <span className="text-[var(--c-errored)]" title={r.message}>
                          {t('benchmarks.polishTts.error', { defaultValue: 'Error' })}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="py-2 ps-4 pe-3 text-[11px] text-[var(--fg-dim)] max-w-0 w-full">
                    {(() => {
                      const noteKey = PL_TTS_NOTE_KEYS[row.id];
                      const localizedNotes = noteKey
                        ? t(`benchmarks.polishTts.notes.${noteKey}`, { defaultValue: row.notes })
                        : row.notes;
                      return (
                        <span className="line-clamp-2 leading-snug text-start" title={localizedNotes}>
                          {localizedNotes}
                        </span>
                      );
                    })()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {blindRound && blindRound.length >= 2 && (
        <div
          data-testid="polish-tts-blind-ab-panel"
          className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[var(--fg-heading)]">
              {t('benchmarks.polishTts.blindAbTitle', {
                defaultValue: 'Blind A/B Polish Audition',
              })}
            </span>
            <span className="text-[10.5px] text-[var(--fg-dim)]">
              {blindRevealed
                ? t('benchmarks.polishTts.blindRevealed', {
                    defaultValue: 'Identities revealed — vote recorded in session.',
                  })
                : t('benchmarks.polishTts.blindPickHint', {
                    defaultValue: 'Listen to each shuffled sample and pick the most natural voice.',
                  })}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {blindRound.map((cand) => {
              const isWinner = blindRevealed && blindWinner === cand.modelId;
              const entryLabel = entries.find((e) => e.id === cand.modelId)?.label ?? cand.modelId;
              return (
                <div
                  key={cand.label}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                    isWinner
                      ? 'border-[var(--c-new)] bg-[var(--c-new)]/10'
                      : 'border-[var(--border)] bg-[var(--panel)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handlePlayBlindSample(cand)}
                    className="inline-flex items-center gap-1 text-[var(--accent)] cursor-pointer"
                  >
                    {playingLabel === cand.label ? <Square size={11} /> : <Play size={11} />}
                    <span className="font-medium">{cand.label}</span>
                  </button>
                  {blindRevealed ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[var(--fg)]">
                      {isWinner && <Trophy size={11} className="text-[var(--c-new)]" />}
                      {entryLabel}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleVoteBlind(cand)}
                      className="px-1.5 py-0.5 rounded border border-[var(--border-strong)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[10px] text-[var(--fg)] cursor-pointer"
                    >
                      {t('benchmarks.polishTts.pickWinnerBtn', { defaultValue: 'Pick' })}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
