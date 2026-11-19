import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendHistoryEntry,
  buildEngineTrendSeries,
  buildHistoryEntryFromRows,
  buildOverallTrendSeries,
  computeTrendDirection,
  listTrackedEnginesInHistory,
  parseBenchmarkHistoryJson,
  removeHistoryEntry,
  serializeBenchmarkHistoryJson,
  type BenchmarkHistoryEntry,
} from './benchmarkHistory.ts';
import type { EnhancedSnapshotEngineRow } from './benchmarkSnapshotDiff.ts';

function makeRow(
  overrides: Partial<EnhancedSnapshotEngineRow> &
    Pick<EnhancedSnapshotEngineRow, 'id' | 'name' | 'kind'>
): EnhancedSnapshotEngineRow {
  return {
    tested: true,
    overallScore: 80,
    qualityScore: 82,
    warmP50Ms: 120,
    p99Ms: 180,
    ghostingRiskPct: overrides.kind === 'ocr' ? 3.5 : null,
    costUnitUsd: 0,
    valueScore: 90,
    ...overrides,
  };
}

describe('benchmarkHistory service', () => {
  it('builds a history entry with accurate aggregate OCR and Translator KPIs', () => {
    const rows: EnhancedSnapshotEngineRow[] = [
      makeRow({ id: 'windows_ocr', name: 'Windows OCR', kind: 'ocr', overallScore: 84.2, warmP50Ms: 60 }),
      makeRow({ id: 'rapid_ocr', name: 'RapidOCR', kind: 'ocr', overallScore: 91.5, warmP50Ms: 100 }),
      makeRow({ id: 'untested_ocr', name: 'Untested', kind: 'ocr', tested: false, overallScore: 0, warmP50Ms: 0 }),
      makeRow({ id: 'GoogleFree', name: 'Google Free', kind: 'translator', overallScore: 86.4, warmP50Ms: 240 }),
      makeRow({ id: 'DeepL', name: 'DeepL', kind: 'translator', overallScore: 92.8, warmP50Ms: 360 }),
    ];

    const entry = buildHistoryEntryFromRows(rows, {
      id: 'run_1',
      label: 'Run #1',
      timestampIso: '2026-11-18T10:00:00.000Z',
      schemaVersion: '2026.11.v2',
      hardwareLabel: 'WIN (x64) • 16T',
    });

    assert.equal(entry.testedOcrCount, 2);
    assert.equal(entry.testedTranslatorCount, 2);
    assert.equal(entry.topOcrScore, 91.5);
    assert.equal(entry.topTranslatorScore, 92.8);
    assert.equal(entry.avgOcrWarmP50Ms, 80);
    assert.equal(entry.avgTranslatorWarmP50Ms, 300);
    assert.equal(entry.rows.length, 4);
  });

  it('caps history length via FIFO pruning and supports removing entries by id', () => {
    let history: BenchmarkHistoryEntry[] = [];
    for (let i = 1; i <= 5; i++) {
      const entry = buildHistoryEntryFromRows(
        [makeRow({ id: 'windows_ocr', name: 'Windows OCR', kind: 'ocr', overallScore: 70 + i })],
        {
          id: `run_${i}`,
          label: `Run #${i}`,
          timestampIso: `2026-11-1${i}T10:00:00.000Z`,
          schemaVersion: '2026.11.v2',
          hardwareLabel: 'WIN',
        }
      );
      history = appendHistoryEntry(history, entry, 3);
    }

    assert.equal(history.length, 3);
    assert.deepEqual(
      history.map((e) => e.id),
      ['run_3', 'run_4', 'run_5']
    );

    const afterDelete = removeHistoryEntry(history, 'run_4');
    assert.deepEqual(
      afterDelete.map((e) => e.id),
      ['run_3', 'run_5']
    );
  });

  it('computes trend directions accurately for higher-is-better and lower-is-better metrics', () => {
    assert.equal(computeTrendDirection([80, 82, 85.4]), 'improving');
    assert.equal(computeTrendDirection([85, 81]), 'declining');
    assert.equal(computeTrendDirection([80, 80.2]), 'flat');
    assert.equal(computeTrendDirection([80]), 'flat');

    // Latency: lower is better
    assert.equal(computeTrendDirection([180, 150, 120], { lowerIsBetter: true }), 'improving');
    assert.equal(computeTrendDirection([120, 165], { lowerIsBetter: true }), 'declining');
    assert.equal(computeTrendDirection([120, 122], { lowerIsBetter: true }), 'flat');
  });

  it('extracts overall and per-engine trend series with deltas', () => {
    const run1 = buildHistoryEntryFromRows(
      [
        makeRow({ id: 'windows_ocr', name: 'Windows OCR', kind: 'ocr', overallScore: 80, warmP50Ms: 90 }),
        makeRow({ id: 'GoogleFree', name: 'Google Free', kind: 'translator', overallScore: 82, warmP50Ms: 310 }),
      ],
      {
        id: 'r1',
        label: 'Baseline',
        timestampIso: '2026-11-17T10:00:00.000Z',
        schemaVersion: '2026.11.v2',
        hardwareLabel: 'WIN',
      }
    );
    const run2 = buildHistoryEntryFromRows(
      [
        makeRow({ id: 'windows_ocr', name: 'Windows OCR', kind: 'ocr', overallScore: 86.5, warmP50Ms: 65 }),
        makeRow({ id: 'GoogleFree', name: 'Google Free', kind: 'translator', overallScore: 84, warmP50Ms: 280 }),
      ],
      {
        id: 'r2',
        label: 'After ONNX',
        timestampIso: '2026-11-18T10:00:00.000Z',
        schemaVersion: '2026.11.v2',
        hardwareLabel: 'WIN',
      }
    );

    const history = [run1, run2];
    const overall = buildOverallTrendSeries(history);
    assert.equal(overall.topOcrScore.length, 2);
    assert.equal(overall.topOcrScore[1].value, 86.5);
    assert.equal(overall.avgTranslatorWarmP50Ms[0].value, 310);

    const tracked = listTrackedEnginesInHistory(history);
    assert.equal(tracked.length, 2);
    assert.equal(tracked[0].appearances, 2);

    const ocrSeries = buildEngineTrendSeries(history, 'windows_ocr', 'ocr');
    assert.ok(ocrSeries);
    assert.equal(ocrSeries.scoreDirection, 'improving');
    assert.equal(ocrSeries.latencyDirection, 'improving');
    assert.equal(ocrSeries.scoreDeltaFromFirst, 6.5);
    assert.equal(ocrSeries.latencyDeltaFromFirstMs, -25);
  });

  it('round-trips serialized history JSON and rejects invalid payloads', () => {
    const run = buildHistoryEntryFromRows(
      [makeRow({ id: 'rapid_ocr', name: 'RapidOCR', kind: 'ocr', overallScore: 90, warmP50Ms: 75 })],
      {
        id: 'r_json',
        label: 'Export Test',
        timestampIso: '2026-11-18T12:00:00.000Z',
        schemaVersion: '2026.11.v2',
        hardwareLabel: 'WIN',
      }
    );

    const raw = serializeBenchmarkHistoryJson([run], '2026-11-18T12:05:00.000Z');
    const parsed = parseBenchmarkHistoryJson(raw);
    assert.ok(parsed);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].id, 'r_json');
    assert.equal(parsed[0].rows[0].overallScore, 90);

    assert.equal(parseBenchmarkHistoryJson('not-json'), null);
    assert.equal(parseBenchmarkHistoryJson(JSON.stringify({ format: 'wrong', entries: [] })), null);
  });
});
