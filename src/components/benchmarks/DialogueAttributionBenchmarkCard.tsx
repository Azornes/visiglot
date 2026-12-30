import React, { useState } from 'react';
import { CheckCircle2, Download, Loader2, Play, Users, XCircle } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../api/tauri';
import { downloadTextFile } from '../../shared-ui';
import {
  buildDialogueAttributionPrompt,
  DIALOGUE_ATTRIBUTION_CASES,
  scoreDialogueAttributionResponse,
  type AttributionEvaluationResult,
} from '../../services/dialogueAttributionBenchmark';
import type { AppSettings } from '../../types';

interface DialogueAttributionBenchmarkCardProps {
  settings: AppSettings;
}

export const DialogueAttributionBenchmarkCard: React.FC<DialogueAttributionBenchmarkCardProps> = ({
  settings,
}) => {
  const { t } = useTranslation();
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<AttributionEvaluationResult[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRun = async () => {
    setRunning(true);
    setErrorMsg(null);
    setResults([]);
    const next: AttributionEvaluationResult[] = [];
    try {
      for (const item of DIALOGUE_ATTRIBUTION_CASES) {
        const prompt = buildDialogueAttributionPrompt(item);
        const t0 = performance.now();
        try {
          const res = await api.evaluateLlmJudge(prompt, settings.llm);
          const latencyMs = Math.round(performance.now() - t0);
          next.push(scoreDialogueAttributionResponse(item, res.content, latencyMs));
        } catch (err) {
          next.push({
            caseId: item.id,
            caseTitle: item.title,
            jsonValid: false,
            latencyMs: Math.round(performance.now() - t0),
            accuracyPct: 0,
            aliasAccuracyPct: null,
            lineScores: [],
            rawError: String(err),
          });
        }
        setResults([...next]);
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setRunning(false);
    }
  };

  const avgAccuracy =
    results.length > 0
      ? Math.round(results.reduce((acc, r) => acc + r.accuracyPct, 0) / results.length)
      : null;
  const validJsonRate =
    results.length > 0
      ? Math.round((results.filter((r) => r.jsonValid).length / results.length) * 100)
      : null;

  const handleExport = () => {
    downloadTextFile(
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          model: settings.llm?.chat_model || settings.llm?.model || 'configured-llm',
          avgAccuracyPct: avgAccuracy,
          validJsonPct: validJsonRate,
          results,
        },
        null,
        2
      ),
      `visiglot-dialogue-attribution-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
  };

  return (
    <section
      data-testid="dialogue-attribution-benchmark-card"
      className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users size={15} className="text-[var(--accent)]" />
          <h3 className="text-[13px] font-semibold text-[var(--fg-heading)]">
            {t('benchmarks.dialogueAttr.title', {
              defaultValue: 'LLM Dialogue Attribution Benchmark (Audiobook Casting)',
            })}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {avgAccuracy !== null && (
            <span className="text-[11px] font-mono text-[var(--fg-dim)] tabular-nums">
              {t('benchmarks.dialogueAttr.summary', {
                acc: avgAccuracy,
                json: validJsonRate ?? 0,
                defaultValue: 'Accuracy {{acc}}% · Valid JSON {{json}}%',
              })}
            </span>
          )}
          <button
            type="button"
            disabled={results.length === 0}
            onClick={handleExport}
            className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            <Download size={12} />
            <span>{t('benchmarks.polishTts.exportJsonBtn', { defaultValue: 'Export JSON' })}</span>
          </button>
          <button
            type="button"
            data-testid="dialogue-attribution-run-btn"
            disabled={running}
            onClick={() => void handleRun()}
            className="btn-secondary !py-1 !px-2.5 text-[11px] flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
          >
            {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
            <span>{t('benchmarks.dialogueAttr.runBtn', { defaultValue: 'Run attribution test' })}</span>
          </button>
        </div>
      </div>

      <p className="text-[11px] text-[var(--fg-dim)]">
        {t('benchmarks.dialogueAttr.subtitle', {
          defaultValue:
            'Evaluates your configured LLM on Polish & English multi-speaker excerpts with aliases and implicit turn-taking (AudioBard-style check).',
        })}
      </p>

      {errorMsg && (
        <div className="text-[11px] text-[var(--c-errored)] font-mono">{errorMsg}</div>
      )}

      {results.length > 0 && (
        <div className="space-y-2">
          {results.map((r) => (
            <details
              key={r.caseId}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/40 px-3 py-2 text-[11.5px]"
            >
              <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--fg)]">{r.caseTitle}</span>
                <span className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums">
                  {r.jsonValid ? (
                    <span className="inline-flex items-center gap-1 text-[var(--c-working)]">
                      <CheckCircle2 size={11} /> JSON OK
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[var(--c-errored)]">
                      <XCircle size={11} /> JSON ERR
                    </span>
                  )}
                  <span className="text-[var(--fg)]">{r.accuracyPct}%</span>
                  {r.aliasAccuracyPct !== null && (
                    <span className="text-[var(--fg-dim)]">
                      {t('benchmarks.dialogueAttr.aliasShort', { defaultValue: 'alias' })} {r.aliasAccuracyPct}%
                    </span>
                  )}
                  <span className="text-[var(--fg-dim)]">{r.latencyMs}ms</span>
                </span>
              </summary>
              <div className="pt-2 space-y-1">
                {r.rawError && (
                  <div className="text-[10.5px] text-[var(--c-errored)] font-mono">{r.rawError}</div>
                )}
                {r.lineScores.map((ls) => (
                  <div
                    key={ls.index}
                    className={`flex flex-wrap items-center justify-between gap-2 text-[10.5px] py-0.5 border-t border-[var(--border)]/40 ${
                      ls.correct ? 'text-[var(--fg-dim)]' : 'text-[var(--c-errored)]'
                    }`}
                  >
                    <span className="truncate max-w-md">{ls.text}</span>
                    <span className="font-mono whitespace-nowrap">
                      {ls.correct ? '✓' : '✗'} {ls.predictedSpeaker || '—'} ({ls.expectedSpeaker})
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
};
