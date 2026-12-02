import type React from 'react';
import { downloadTextFile, soundEffects } from '../../shared-ui';
import { readTextUploadFile } from '../../utils/download';
import { exportAllMeasuredBenchmarksJson } from '../../services/benchmarkEngine';
import {
  parseSnapshotJsonToEnhancedRows,
  type ParsedBenchmarkSnapshot,
} from '../../services/benchmarkSnapshotDiff';

export function uploadAndParseBenchmarkSnapshot(params: {
  event: React.ChangeEvent<HTMLInputElement>;
  requireNonEmptyRows?: boolean;
  onParsed: (parsed: ParsedBenchmarkSnapshot, rawText: string, file: { name: string }) => void;
  onInvalid: () => void;
}): void {
  readTextUploadFile({
    event: params.event,
    onLoaded: (text, file) => {
      const parsed = parseSnapshotJsonToEnhancedRows(text, file.name);
      if (!parsed || (params.requireNonEmptyRows && parsed.rows.length === 0)) {
        soundEffects.playErrorTone();
        params.onInvalid();
        return;
      }
      params.onParsed(parsed, text, file);
    },
  });
}

export function exportAllBenchmarksSnapshotJsonFile(filename: string): void {
  const json = exportAllMeasuredBenchmarksJson();
  downloadTextFile(json, filename, 'application/json');
}
