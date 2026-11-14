import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  Calculator,
  CheckCircle2,
  Copy,
  GitCompare,
  Sparkles,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { EngineIcon } from '../common/EngineIcons';
import {
  buildEngineDrilldownReport,
  buildHeadToHeadDiffReport,
  OCR_ENGINE_BENCHMARKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  type EngineDrilldownSampleItem,
} from '../../services/benchmarkEngine';

export interface EngineDrilldownModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode: 'drilldown' | 'diff';
  engineType: 'ocr' | 'translator';
  engineId: string;
  diffEngineBId?: string;
}

const SampleDiagnosticCard: React.FC<{
  item: EngineDrilldownSampleItem;
  tone: 'worst' | 'best';
}> = ({ item, tone }) => (
  <div
    data-testid={`drilldown-${tone}-item-${item.id}`}
    className={`p-3 rounded-xl border flex flex-col gap-1.5 text-[11.5px] ${
      tone === 'worst'
        ? 'bg-red-500/8 border-red-500/30'
        : 'bg-emerald-500/8 border-emerald-500/30'
    }`}
  >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="font-bold text-[var(--fg-heading)] truncate">{item.label}</span>
        <span className="text-[10px] font-mono text-[var(--fg-dim)]">{item.subLabel}</span>
      </div>
      <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
        {item.durationMs > 0 && (
          <span className="text-[var(--fg-dim)]">{item.durationMs} ms</span>
        )}
        <span
          className={`px-1.5 py-0.5 rounded font-bold ${
            item.score >= 85
              ? 'bg-emerald-500/15 text-emerald-400'
              : item.score >= 60
                ? 'bg-amber-500/15 text-amber-400'
                : 'bg-red-500/15 text-red-400'
          }`}
        >
          {item.score} pkt
        </span>
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] pt-1">
      <div className="bg-[var(--panel)]/70 border border-[var(--border)]/60 rounded-lg p-2">
        <span className="text-[9.5px] uppercase font-bold text-[var(--fg-dim)] block mb-0.5">
          Źródło / Oczekiwane
        </span>
        <span className="text-[var(--fg)] select-text break-words line-clamp-3">
          {item.sourceText}
        </span>
      </div>
      <div className="bg-[var(--panel)]/70 border border-[var(--border)]/60 rounded-lg p-2">
        <span className="text-[9.5px] uppercase font-bold text-[var(--fg-dim)] block mb-0.5">
          Wynik silnika
        </span>
        <span className="text-[var(--fg-heading)] font-medium select-text break-words line-clamp-3">
          {item.outputText}
        </span>
      </div>
      <div className="bg-[var(--panel)]/70 border border-[var(--border)]/60 rounded-lg p-2">
        <span className="text-[9.5px] uppercase font-bold text-[var(--fg-dim)] block mb-0.5">
          Referencja wzorcowa
        </span>
        <span className="text-[var(--fg-dim)] select-text break-words line-clamp-3">
          {item.referenceText}
        </span>
      </div>
    </div>

    {item.issues.length > 0 && (
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {item.issues.map((iss, idx) => (
          <span
            key={idx}
            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35"
          >
            {iss}
          </span>
        ))}
      </div>
    )}
  </div>
);

export const EngineDrilldownModal: React.FC<EngineDrilldownModalProps> = ({
  isOpen,
  onClose,
  initialMode,
  engineType,
  engineId,
  diffEngineBId,
}) => {
  const [mode, setMode] = useState<'drilldown' | 'diff'>(initialMode);
  const [selectedAId, setSelectedAId] = useState<string>(engineId);
  const [selectedBId, setSelectedBId] = useState<string>(() => {
    if (diffEngineBId && diffEngineBId !== engineId) return diffEngineBId;
    const pool =
      engineType === 'ocr'
        ? OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && o.role !== 'layout_detector')
        : TRANSLATOR_ENGINE_BENCHMARKS.filter((t) => t.tested && t.role !== 'dictionary');
    const other = pool.find((e) => e.id !== engineId);
    return other?.id || engineId;
  });
  const [diffOnlyNotable, setDiffOnlyNotable] = useState<boolean>(false);

  // Sync props when reopened for a different engine or mode
  React.useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setSelectedAId(engineId);
    if (diffEngineBId && diffEngineBId !== engineId) {
      setSelectedBId(diffEngineBId);
    } else {
      const pool =
        engineType === 'ocr'
          ? OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && o.role !== 'layout_detector')
          : TRANSLATOR_ENGINE_BENCHMARKS.filter((t) => t.tested && t.role !== 'dictionary');
      const other = pool.find((e) => e.id !== engineId);
      if (other) setSelectedBId(other.id);
    }
  }, [isOpen, initialMode, engineType, engineId, diffEngineBId]);

  const testedCandidates = useMemo(
    () =>
      engineType === 'ocr'
        ? OCR_ENGINE_BENCHMARKS.filter((o) => o.tested && o.role !== 'layout_detector')
        : TRANSLATOR_ENGINE_BENCHMARKS.filter((t) => t.tested && t.role !== 'dictionary'),
    [engineType]
  );

  const report = useMemo(
    () => (isOpen ? buildEngineDrilldownReport(engineType, selectedAId) : null),
    [isOpen, engineType, selectedAId]
  );

  const diffReport = useMemo(
    () =>
      isOpen && mode === 'diff'
        ? buildHeadToHeadDiffReport(engineType, selectedAId, selectedBId)
        : null,
    [isOpen, mode, engineType, selectedAId, selectedBId]
  );

  const visibleDiffItems = useMemo(() => {
    if (!diffReport) return [];
    return diffOnlyNotable
      ? diffReport.allItems.filter((it) => Math.abs(it.deltaAB) >= 3)
      : diffReport.allItems;
  }, [diffReport, diffOnlyNotable]);

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="960px"
      maxHeight="88vh"
      icon={mode === 'diff' ? <GitCompare size={17} /> : <Activity size={17} />}
      title={
        mode === 'diff'
          ? `Porównanie A ↔ B (${engineType === 'ocr' ? 'Silniki OCR' : 'Tłumacze'})`
          : `Diagnostyka silnika: ${report?.engineName || selectedAId}`
      }
      subtitle={
        mode === 'diff'
          ? 'Bezpośrednie porównanie wyników na wspólnych próbkach i scenach testowych'
          : 'Rozbicie punktacji („Dlaczego taki wynik?”), stabilność ogona P95/P50 oraz najgorsze próbki'
      }
      headerActions={
        <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--control-bg)] p-0.5 text-[11px]">
          <button
            type="button"
            data-testid="modal-tab-drilldown"
            onClick={() => setMode('drilldown')}
            className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
              mode === 'drilldown'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            Diagnostyka i próbki
          </button>
          <button
            type="button"
            data-testid="modal-tab-diff"
            onClick={() => setMode('diff')}
            className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
              mode === 'diff'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--fg-dim)] hover:text-[var(--fg)]'
            }`}
          >
            Porównaj A ↔ B
          </button>
        </div>
      }
    >
      {mode === 'drilldown' && report ? (
        <div data-testid="engine-drilldown-body" className="flex flex-col gap-4 p-1">
          {/* Header summary bar */}
          <div className="bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[var(--panel)] border border-[var(--border)] flex items-center justify-center shrink-0">
                <EngineIcon id={report.engineId} size={22} />
              </div>
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    aria-label="Wybierz silnik do diagnostyki"
                    value={selectedAId}
                    onChange={(e) => setSelectedAId(e.target.value)}
                    className="px-2 py-0.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[13px] font-bold text-[var(--fg-heading)]"
                  >
                    {testedCandidates.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.overallScore} pkt)
                      </option>
                    ))}
                  </select>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    {report.provenanceLabel}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--fg-dim)] font-mono mt-0.5">
                  {report.badge} • Przetestowane: {report.worstSamples.length > 0 ? 'tak' : 'brak danych'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right font-mono tabular-nums">
                <span className="text-[10px] uppercase text-[var(--fg-dim)] block">
                  Wynik główny
                </span>
                <span className="text-[20px] font-bold text-[var(--accent)]">
                  {report.overallScore} pkt
                </span>
              </div>
              <button
                type="button"
                data-testid="drilldown-open-diff-btn"
                onClick={() => setMode('diff')}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ArrowLeftRight size={13} />
                <span>Zestaw A ↔ B</span>
              </button>
            </div>
          </div>

          {/* 1. Score Attribution Breakdown ("Dlaczego taki wynik?") */}
          {report.attribution && (
            <div
              data-testid="drilldown-attribution-panel"
              className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-3.5 flex flex-col gap-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Calculator size={15} className="text-[var(--accent)]" />
                  <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                    Dlaczego taki wynik? (Rozbicie punktacji)
                  </h4>
                </div>
                <span className="text-[11px] font-mono font-bold text-[var(--fg)] bg-[var(--control-bg)] px-2 py-0.5 rounded border border-[var(--border)] tabular-nums">
                  {report.attribution.formulaSummary}
                </span>
              </div>

              {report.attribution.bottleneckHint && (
                <div
                  data-testid="drilldown-bottleneck-hint"
                  className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11.5px] text-amber-200 flex items-start gap-2"
                >
                  <AlertTriangle size={14} className="text-amber-400 shrink-0 mt-0.5" />
                  <span>{report.attribution.bottleneckHint}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {report.attribution.components.map((comp, idx) => (
                  <div
                    key={idx}
                    className={`p-2.5 rounded-lg border flex flex-col gap-0.5 ${
                      comp.tone === 'penalty'
                        ? 'bg-rose-500/10 border-rose-500/35'
                        : comp.tone === 'positive'
                          ? 'bg-emerald-500/8 border-emerald-500/30'
                          : 'bg-[var(--control-bg)]/50 border-[var(--border)]'
                    }`}
                  >
                    <span className="text-[10px] text-[var(--fg-dim)]">{comp.label}</span>
                    <span className="font-mono font-bold text-[13px] text-[var(--fg-heading)] tabular-nums">
                      {comp.value}
                    </span>
                    {comp.impactNote && (
                      <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                        {comp.impactNote}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. Tail Latency Stability (P95 / P50) */}
          <div
            data-testid="drilldown-tail-panel"
            className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
              report.tailStability.isTailUnstable
                ? 'bg-amber-500/10 border-amber-500/40'
                : 'bg-[var(--panel)] border-[var(--border)]'
            }`}
          >
            <div className="flex items-center gap-2">
              <Activity
                size={15}
                className={
                  report.tailStability.isTailUnstable ? 'text-amber-400' : 'text-emerald-400'
                }
              />
              <div className="flex flex-col">
                <span className="text-[12px] font-bold text-[var(--fg-heading)]">
                  Stabilność ogona opóźnień (P95 / P50): {report.tailStability.label}
                </span>
                <span className="text-[10.5px] text-[var(--fg-dim)]">
                  Mediana pokazuje typową klatkę, natomiast P95/P99 ostrzega przed nagłymi przycięciami API lub dysku.
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
              <div className="px-2 py-1 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                <span className="text-[var(--fg-dim)]">Warm P50:</span>{' '}
                <strong className="text-[var(--fg-heading)]">{report.warmP50Ms} ms</strong>
              </div>
              <div className="px-2 py-1 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                <span className="text-[var(--fg-dim)]">P95:</span>{' '}
                <strong className={report.tailStability.isTailUnstable ? 'text-amber-400' : 'text-[var(--fg-heading)]'}>
                  {report.p95LatencyMs} ms
                </strong>
              </div>
              <div className="px-2 py-1 rounded bg-[var(--control-bg)] border border-[var(--border)]">
                <span className="text-[var(--fg-dim)]">P99:</span>{' '}
                <strong className="text-[var(--fg-heading)]">{report.p99LatencyMs} ms</strong>
              </div>
              {report.coldStartMs !== null && (
                <div className="px-2 py-1 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300">
                  Cold Start: <strong>{(report.coldStartMs / 1000).toFixed(1)}s</strong>
                </div>
              )}
            </div>
          </div>

          {/* 3. Clone / Similarity Evidence (if flagged) */}
          {report.cloneEvidence && report.cloneEvidence.length > 0 && (
            <div
              data-testid="drilldown-clone-evidence"
              className="bg-rose-500/8 border border-rose-500/35 rounded-xl p-3.5 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Copy size={14} className="text-rose-400" />
                  <h4 className="text-[12.5px] font-bold text-rose-300">
                    Dowody zbieżności z{' '}
                    {report.cloneOfEngineId || report.similarToOcrId} (
                    {report.cloneOverlapPct || report.ocrSimilarityPct}%)
                  </h4>
                </div>
                <span className="text-[10px] font-mono text-[var(--fg-dim)]">
                  {report.cloneEvidence.filter((x) => x.exactMatch).length}/
                  {report.cloneEvidence.length} identycznych próbek 1:1
                </span>
              </div>

              <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
                {report.cloneEvidence.map((ev, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-[var(--panel)] border border-[var(--border)] grid grid-cols-1 md:grid-cols-12 gap-2 text-[10.5px] items-center"
                  >
                    <div className="md:col-span-3 font-mono text-[var(--fg-dim)] truncate" title={ev.sourceText}>
                      {ev.sourceText}
                    </div>
                    <div className="md:col-span-4 text-[var(--fg-heading)] break-words">
                      <span className="text-[9px] uppercase text-[var(--fg-dim)] block">{report.engineName}:</span>
                      {ev.suspectOutput}
                    </div>
                    <div className="md:col-span-4 text-[var(--fg)] break-words">
                      <span className="text-[9px] uppercase text-[var(--fg-dim)] block">
                        {report.cloneOfEngineId || report.similarToOcrId}:
                      </span>
                      {ev.canonicalOutput}
                    </div>
                    <div className="md:col-span-1 text-right font-mono font-bold tabular-nums">
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          ev.exactMatch
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {ev.similarityPct}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. Bottom-3 Worst Samples */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <AlertTriangle size={14} className="text-red-400" />
              <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                Najgorsze {report.worstSamples.length} {engineType === 'ocr' ? 'sceny' : 'próbki'} (Bottom-3)
              </h4>
            </div>
            {report.worstSamples.length === 0 ? (
              <span className="text-[11px] text-[var(--fg-dim)]">Brak szczegółowych próbek w zapisie.</span>
            ) : (
              <div className="flex flex-col gap-2">
                {report.worstSamples.map((item) => (
                  <SampleDiagnosticCard key={item.id} item={item} tone="worst" />
                ))}
              </div>
            )}
          </div>

          {/* 5. Top-2 Best Samples */}
          {report.bestSamples.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <Award size={14} className="text-emerald-400" />
                <h4 className="text-[12.5px] font-bold text-[var(--fg-heading)]">
                  Najlepsze trafienia (Top-2)
                </h4>
              </div>
              <div className="flex flex-col gap-2">
                {report.bestSamples.map((item) => (
                  <SampleDiagnosticCard key={item.id} item={item} tone="best" />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : mode === 'diff' && diffReport ? (
        <div data-testid="head-to-head-diff-body" className="flex flex-col gap-4 p-1">
          {/* Selector Bar A vs B */}
          <div className="bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                data-testid="diff-select-a"
                aria-label="Silnik A"
                value={selectedAId}
                onChange={(e) => setSelectedAId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[12px] font-bold text-[var(--fg-heading)]"
              >
                {testedCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    A: {c.name} ({c.overallScore} pkt)
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-label="Zamień silniki A i B"
                onClick={() => {
                  const prevA = selectedAId;
                  setSelectedAId(selectedBId);
                  setSelectedBId(prevA);
                }}
                className="p-1.5 rounded-lg bg-[var(--panel)] hover:bg-[var(--accent)] hover:text-white border border-[var(--border)] cursor-pointer transition-colors"
              >
                <ArrowLeftRight size={14} />
              </button>

              <select
                data-testid="diff-select-b"
                aria-label="Silnik B"
                value={selectedBId}
                onChange={(e) => setSelectedBId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[12px] font-bold text-[var(--fg-heading)]"
              >
                {testedCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    B: {c.name} ({c.overallScore} pkt)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
              <span className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 font-bold">
                A wygrywa: {diffReport.aWinsCount}
              </span>
              <span className="px-2 py-1 rounded bg-[var(--panel)] text-[var(--fg-dim)] border border-[var(--border)]">
                Remis: {diffReport.tiesCount}
              </span>
              <span className="px-2 py-1 rounded bg-sky-500/15 text-sky-400 border border-sky-500/35 font-bold">
                B wygrywa: {diffReport.bWinsCount}
              </span>
              <span className="px-2 py-1 rounded bg-[var(--panel)] border border-[var(--border)] text-[var(--fg-heading)] font-bold">
                Śr. Δ (A−B): {diffReport.avgDeltaAB >= 0 ? `+${diffReport.avgDeltaAB}` : diffReport.avgDeltaAB} pkt
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--fg-dim)]">
              Wspólne {engineType === 'ocr' ? 'sceny' : 'próbki'}: <strong>{diffReport.comparedCount}</strong> (posortowane od największej różnicy wyników)
            </span>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={diffOnlyNotable}
                onChange={(e) => setDiffOnlyNotable(e.target.checked)}
                className="accent-[var(--accent)] cursor-pointer"
              />
              <span>Tylko różnice ≥ 3 pkt</span>
            </label>
          </div>

          <div className="flex flex-col gap-2.5 max-h-[52vh] overflow-y-auto pr-1">
            {visibleDiffItems.length === 0 ? (
              <div className="p-4 rounded-xl bg-[var(--control-bg)]/40 border border-dashed border-[var(--border)] text-center text-[11.5px] text-[var(--fg-dim)]">
                Brak wspólnych próbek o wybranych kryteriach.
              </div>
            ) : (
              visibleDiffItems.map((it) => (
                <div
                  key={it.id}
                  data-testid={`diff-row-${it.id}`}
                  className="p-3 rounded-xl bg-[var(--panel)] border border-[var(--border)] flex flex-col gap-2 text-[11.5px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--fg-heading)]">{it.label}</span>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-400 font-bold">
                        A: {it.scoreA} pkt ({it.durationMsA}ms)
                      </span>
                      <span className="text-[var(--fg-dim)]">vs</span>
                      <span className="text-sky-400 font-bold">
                        B: {it.scoreB} pkt ({it.durationMsB}ms)
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold border ${
                          it.deltaAB > 1.5
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                            : it.deltaAB < -1.5
                              ? 'bg-sky-500/15 text-sky-400 border-sky-500/35'
                              : 'bg-[var(--control-bg)] text-[var(--fg-dim)] border-[var(--border)]'
                        }`}
                      >
                        Δ {it.deltaAB >= 0 ? `+${it.deltaAB}` : it.deltaAB}
                      </span>
                    </div>
                  </div>

                  <div className="text-[10.5px] text-[var(--fg-dim)] bg-[var(--control-bg)]/40 rounded px-2 py-1 select-text">
                    <strong className="text-[var(--fg)]">Źródło:</strong> {it.sourceText}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div className="p-2 rounded-lg bg-[var(--control-bg)]/50 border border-emerald-500/25">
                      <span className="text-[9.5px] font-bold uppercase text-emerald-400 block mb-0.5">
                        {diffReport.engineAName}
                      </span>
                      <span className="text-[var(--fg-heading)] select-text break-words">
                        {it.outputA}
                      </span>
                    </div>
                    <div className="p-2 rounded-lg bg-[var(--control-bg)]/50 border border-sky-500/25">
                      <span className="text-[9.5px] font-bold uppercase text-sky-400 block mb-0.5">
                        {diffReport.engineBName}
                      </span>
                      <span className="text-[var(--fg-heading)] select-text break-words">
                        {it.outputB}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="p-6 text-center text-[12px] text-[var(--fg-dim)] flex flex-col items-center gap-2">
          <Sparkles size={20} className="text-[var(--accent)]" />
          <span>Brak danych diagnostycznych dla wybranego silnika. Uruchom test na żywo.</span>
          <span className="inline-flex items-center gap-1 text-[10.5px]">
            <CheckCircle2 size={12} /> Wybierz inny przetestowany silnik z listy.
          </span>
        </div>
      )}
    </Modal>
  );
};
