#!/usr/bin/env node
/**
 * Cross-platform unit test runner for Visiglot.
 *
 * Keeps `package.json`'s `"test"` command well under Windows' 8,191-char
 * `cmd.exe` limit while executing every listed test suite with Node's
 * isolated test runner (`node --test`).
 */

import { spawnSync } from 'node:child_process';
import process from 'node:process';

const SCRIPT_TESTS = [
  'scripts/changelog.test.mjs',
  'scripts/check-extensions.test.mjs',
  'scripts/check-version.test.mjs',
  'scripts/comment-guard.test.mjs',
  'scripts/pr-description.test.mjs',
  'scripts/pr-files.test.mjs',
  'scripts/supply-chain.test.mjs',
];

const TS_TESTS = [
  'src/utils/llamaSwapConfig.test.ts',
  'src/i18n/i18n.test.ts',
  'src/i18n/lazyLocale.test.ts',
  'src/hooks/usePluginReloader.test.ts',
  'src/hooks/useModelDownloader.test.ts',
  'src/hooks/useRecordingTimer.test.ts',
  'src/hooks/useMicLevelTest.test.ts',
  'src/hooks/useEdgeSpeechPack.test.ts',
  'src/hooks/useTtsAudioPlayback.test.ts',
  'src/hooks/useReferenceAudioSample.test.ts',
  'src/utils/referenceSampleAsr.test.ts',
  'src/utils/managedFileDrop.test.ts',
  'src/utils/engineCategories.test.ts',
  'src/utils/engineCategories/executionMethod.test.ts',
  'src/utils/engineCategories/ocr.test.ts',
  'src/utils/engineCategories/speechTts.test.ts',
  'src/utils/engineCategories/translation.test.ts',
  'src/utils/pluginSchemas.test.ts',
  'src/components/settings/pluginCatalogFilters.test.ts',
  'src/components/settings/engineTestHelpers.test.ts',
  'src/components/settings/settingsSharedHelpers.test.ts',
  'src/components/settings/settingsPluginMetadata.test.ts',
  'src/components/settings/pluginDropzoneHelpers.test.ts',
  'src/utils/speech.test.ts',
  'src/utils/audioCaptureSession.test.ts',
  'src/utils/audioRecorder.test.ts',
  'src/utils/wavCodec.test.ts',
  'src/api/tauriBrowserPolyfill.test.ts',
  'src/utils/download.test.ts',
  'src/utils/languages.test.ts',
  'src/utils/textFormat.test.ts',
  'src/utils/glossary.test.ts',
  'src/utils/textCleanupRules.test.ts',
  'src/utils/translationTextPipeline.test.ts',
  'src/utils/gameProfiles.test.ts',
  'src/utils/translationMemory.test.ts',
  'src/utils/tmxFormat.test.ts',
  'src/utils/chatSessions.test.ts',
  'src/utils/batchOcrQueue.test.ts',
  'src/utils/zipArchive.test.ts',
  'src/utils/textSelection.test.ts',
  'src/utils/imageClipboard.test.ts',
  'src/utils/translationResilience.test.ts',
  'src/utils/persistentStore.test.ts',
  'src/utils/historyExport.test.ts',
  'src/utils/settingsSearch.test.ts',
  'src/utils/modelCenter.test.ts',
  'src/utils/commandPalette.test.ts',
  'src/services/smartLineFilter.test.ts',
  'src/services/subtitleOperations.test.ts',
  'src/services/subtitleCleanup.test.ts',
  'src/services/subtitleQa.test.ts',
  'src/services/subtitleUndo.test.ts',
  'src/services/audiobookHelpers.test.ts',
  'src/services/audiobookAi.test.ts',
  'src/utils/pronunciationLexicon.test.ts',
  'src/services/dubbingUpgrades.test.ts',
  'src/services/dubbingQueue.test.ts',
  'src/services/dubbingTimeline.test.ts',
  'src/services/batchAlignment.test.ts',
  'src/services/dubbingQualityReview.test.ts',
  'src/utils/dubbingSettings.test.ts',
  'src/utils/settings.test.ts',
  'src/utils/settingsBackup.test.ts',
  'src/utils/themeEngine.test.ts',
  'src/utils/tabHistory.test.ts',
  'src/utils/windowDrag.test.ts',
  'src/layoutSolver.test.ts',
  'src/components/common/optionControls.test.ts',
  'src/components/ocr/ocrTaskQueue.test.ts',
  'src/components/ocr/voiceTranscriptFinalizer.test.ts',
  'src/components/ocr/enginePoolHelpers.test.ts',
  'src/components/subtitles/subtitleTableLayout.test.ts',
  'src/components/subtitles/videoExportMuxHelpers.test.ts',
  'src/components/chat/chatHelpers.test.ts',
  'src/services/benchmark/pureMetrics.test.ts',
  'src/services/benchmark/benchmarkAnalytics.test.ts',
  'src/services/benchmark/credibilityPipelines.test.ts',
  'src/services/benchmark/ocrProfileBuilder.test.ts',
  'src/services/benchmark/overlayEvaluator.test.ts',
  'src/services/benchmarkMetrics.test.ts',
  'src/services/benchmarkEngine.test.ts',
  'src/services/benchmarkCredibility.test.ts',
  'src/services/benchmarkAdvanced.test.ts',
  'src/services/benchmarkExtendedLabs.test.ts',
  'src/utils/multiResults.test.ts',
  'src/utils/wordDiff.test.ts',
  'src/components/benchmarks/scatterChartLayout.test.ts',
  'src/components/benchmarks/podiumLayout.test.ts',
  'src/components/benchmarks/benchmarkPresentation.test.ts',
  'src/components/benchmarks/benchmarkApplyConfig.test.ts',
  'src/components/benchmarks/benchmarkLabRunners.test.ts',
  'src/services/benchmarkPhase3Labs.test.ts',
  'src/services/benchmarkInsights.test.ts',
  'src/services/benchmarkEnhancements.test.ts',
  'src/services/benchmarkSnapshotDiff.test.ts',
  'src/services/benchmarkHistory.test.ts',
  'src/services/sceneCanvasRenderer.test.ts',
  'src/services/voiceArenaCatalog.test.ts',
  'src/services/voicePolishAdvisor.test.ts',
  'src/services/voiceShowcaseGrouping.test.ts',
];

function runStep(label, args) {
  const res = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (res.error) {
    console.error(`[run-tests] Failed to run ${label}:`, res.error.message);
    process.exit(1);
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runStep('visiglot-mcp.test.mjs', ['scripts/visiglot-mcp.test.mjs']);
runStep('script tests', ['--test', ...SCRIPT_TESTS]);
runStep('TypeScript unit tests', [
  '--experimental-strip-types',
  '--no-warnings',
  '--test',
  ...TS_TESTS,
]);
