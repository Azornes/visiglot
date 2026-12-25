import React, { useMemo } from 'react';
import { ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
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

  const entries = useMemo(() => {
    const models = (sharedCatalog as unknown as { models?: Record<string, CatalogTtsEntry[]> }).models ?? {};
    const pool = [...(models.voxcpm ?? []), ...(models.audiocpp ?? [])];
    const rows: Array<{
      id: string;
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
        <span className="text-[10.5px] text-[var(--fg-dim)]">
          {t('benchmarks.polishTts.subtitle', {
            defaultValue: 'Verified license, VRAM and disk estimates from catalog.json (no synthetic Elo scores)',
          })}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[11.5px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--fg-dim)] text-start">
              <th className="py-1.5 pe-3 font-medium text-start">{t('benchmarks.polishTts.colModel', { defaultValue: 'Model' })}</th>
              <th className="py-1.5 px-2 font-medium text-start">{t('benchmarks.polishTts.colLicense', { defaultValue: 'License' })}</th>
              <th className="py-1.5 px-2 font-medium text-end">{t('benchmarks.polishTts.colVram', { defaultValue: 'Est. VRAM' })}</th>
              <th className="py-1.5 px-2 font-medium text-end">{t('benchmarks.polishTts.colSize', { defaultValue: 'Disk' })}</th>
              <th className="py-1.5 ps-3 font-medium text-start">{t('benchmarks.polishTts.colNotes', { defaultValue: 'Notes' })}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((row) => (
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
                <td className="py-2 ps-3 text-[11px] text-[var(--fg-dim)] max-w-md">{row.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
