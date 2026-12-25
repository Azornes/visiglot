import React, { useMemo, useState } from 'react';
import { Loader2, Play, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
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
  message?: string;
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

export const PolishTtsCatalogCard: React.FC = () => {
  const { t } = useTranslation();
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Record<string, LocalRunResult>>({});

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
        setResults((prev) => ({
          ...prev,
          [row.id]: {
            status: 'ok',
            wallMs,
            durationSec: dur,
            rtf: dur ? Number(((wallMs / 1000) / dur).toFixed(2)) : undefined,
            snrDb: res.audioSnrDb ?? null,
            lufs: res.audioLufs ?? null,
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

  if (entries.length === 0) return null;

  return (
    <section
      data-testid="polish-tts-catalog-card"
      className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 size={15} className="text-[var(--accent)]" />
          <h3 className="text-[13px] font-semibold text-[var(--fg-heading)]">
            {t('benchmarks.polishTts.title', {
              defaultValue: 'Polish Local TTS Reference (Catalog Specs)',
            })}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10.5px] text-[var(--fg-dim)]">
            {t('benchmarks.polishTts.subtitle', {
              defaultValue: 'Verified license, VRAM and disk estimates from catalog.json (no synthetic Elo scores)',
            })}
          </span>
          <button
            type="button"
            data-testid="polish-tts-run-benchmark-btn"
            disabled={running}
            onClick={() => void handleRunLocalBenchmark()}
            className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
            <span>
              {t('benchmarks.polishTts.runBtn', { defaultValue: 'Run local PL test' })}
            </span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[11.5px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--fg-dim)] text-start">
              <th className="py-1.5 pe-3 font-medium text-start">{t('benchmarks.polishTts.colModel', { defaultValue: 'Model' })}</th>
              <th className="py-1.5 px-2 font-medium text-start">{t('benchmarks.polishTts.colLicense', { defaultValue: 'License' })}</th>
              <th className="py-1.5 px-2 font-medium text-end">{t('benchmarks.polishTts.colVram', { defaultValue: 'Est. VRAM' })}</th>
              <th className="py-1.5 px-2 font-medium text-end">{t('benchmarks.polishTts.colSize', { defaultValue: 'Disk' })}</th>
              <th className="py-1.5 px-2 font-medium text-start">{t('benchmarks.polishTts.colMeasured', { defaultValue: 'Measured' })}</th>
              <th className="py-1.5 ps-3 font-medium text-start">{t('benchmarks.polishTts.colNotes', { defaultValue: 'Notes' })}</th>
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
                  <td className="py-2 pe-3 font-medium text-[var(--fg)] whitespace-nowrap">{row.label}</td>
                  <td className="py-2 px-2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                        row.tier === 'commercial-safe'
                          ? 'border-[var(--c-working)]/45 bg-[var(--c-working)]/10 text-[var(--c-working)]'
                          : row.tier === 'non-commercial'
                            ? 'border-[var(--c-errored)]/50 bg-[var(--c-errored)]/10 text-[var(--c-errored)]'
                            : 'border-[var(--c-new)]/50 bg-[var(--c-new)]/10 text-[var(--c-new)]'
                      }`}
                    >
                      {row.tier === 'commercial-safe' ? <ShieldCheck size={10} /> : <ShieldAlert size={10} />}
                      <span>{row.license}</span>
                    </span>
                  </td>
                  <td className="py-2 px-2 text-end font-mono tabular-nums text-[var(--fg)] whitespace-nowrap">
                    {row.vramGb !== null ? `${row.vramGb.toFixed(1)} GB` : '—'}
                  </td>
                  <td className="py-2 px-2 text-end font-mono tabular-nums text-[var(--fg-dim)] whitespace-nowrap">
                    {row.sizeGb !== null ? `${row.sizeGb.toFixed(2)} GB` : '—'}
                  </td>
                  <td className="py-2 px-2 whitespace-nowrap font-mono text-[10.5px]">
                    {!r ? (
                      <span className="text-[var(--fg-dim)]">—</span>
                    ) : r.status === 'ok' ? (
                      <span className="text-[var(--c-working)] tabular-nums">
                        {r.wallMs}ms{r.rtf !== undefined ? ` · RTF ${r.rtf}` : ''}
                        {typeof r.snrDb === 'number' ? ` · SNR ${Math.round(r.snrDb)}dB` : ''}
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
                  <td className="py-2 ps-3 text-[11px] text-[var(--fg-dim)] max-w-md">{row.notes}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
