#!/usr/bin/env node
/**
 * Visiglot Modular E2E Smoke Suite (Chromium via hash-pinned playwright-cli)
 *
 * Runs isolated browser specs against `E2E_BASE_URL` (default `http://localhost:3000`):
 *   - ocr-and-batch
 *   - subtitles-and-dubbing
 *   - audiobooks
 *   - history-chat-benchmarks
 *   - settings-and-modals
 *   - windows-and-csp
 *   - locales-persistence-errors
 *   - rtl-views-audit
 *   - shortcuts-and-altgr
 *   - command-palette-and-logs
 *   - benchmarks-interactive
 *   - responsive-and-a11y
 *   - video-mux-and-ocr-modes
 *   - audiobooks-ai-and-guard
 *   - settings-all-tabs-audit
 *   - i18n-4locale-smoke
 *   - subtitles-timeshift-and-tools
 *   - themes-and-appearance
 *   - history-cross-module-and-empty
 *   - audiobooks-chapter-lifecycle
 *   - dubbing-assets-and-offline
 *   - tm-and-subtitle-settings
 *   - subtitles-dialogs-deep
 *   - model-center-and-scaffold
 *   - chat-threads-and-history-lightbox
 *   - tts-voice-profiles-and-runtime
 *   - locales-pl-de-deep-audit
 *   - subtitles-qa-and-cleanup
 *   - ocr-failover-and-rolling-context
 *   - benchmarks-labs-and-arena
 *   - benchmarks-inspector-and-pending
 *   - speech-recordings-and-quick-glossary
 *   - audiobooks-metadata-and-batch
 *   - settings-backup-and-tm-edges
 *   - tts-audiocpp-and-subtitle-mux
 *   - subtitles-manual-mismatch-and-export
 *   - ocr-batch-sort-and-hooker
 *   - plugins-marketplace-and-tests
 *   - benchmarks-snapshot-diff-and-export
 *   - rtl-interactive-modals
 *   - a11y-focus-escape-audit
 *   - cross-tab-state-and-errors
 *   - responsive-compact-modals
 *   - audiobooks-workspaces-and-export
 *   - history-batch-and-filters
 *   - dubbing-profiles-and-speakers
 *   - settings-translation-llm-ocr-deep
 *   - benchmarks-advisor-and-drilldown
 *   - benchmarks-labs-deep-and-liverunner
 *   - ocr-text-clipboard-and-selection
 *   - audiobooks-nav-segments-and-export-presets
 *   - dubbing-tools-and-video-mux
 *   - subtitles-bulkpaste-shift-find-undo
 *   - settings-glossary-cleanup-file-import
 *   - overlay-inspector-and-snapshot-upload
 *   - language-presets-and-rtl-new-modals
 *   - model-center-folders-checks-and-audiobook-import
 *   - subtitles-dual-export-manual-and-tm-crud
 *   - dubbing-timing-qa-and-video-extract
 *   - plugins-dropzone-filter-and-interactive-test
 *   - pronunciation-lexicon-and-audiobook-player
 *   - model-center-cache-inventory-and-runtime
 *   - ocr-engine-pool-and-modes
 *   - benchmarks-trends-matrix-and-polish-tts
 *   - speech-settings-and-tts-advanced-runtime
 *   - chat-actions-and-subtitle-timeshift-queue
 *   - windows-deep-edge-cases-and-csp
 *   - keyboard-onboarding-palette-and-context
 *   - rtl-ar-and-compact-remaining-surfaces
 *   - ocr-multi-diff-and-anticheat
 *   - plugin-config-renderer-and-tests
 *   - global-capsule-miniplayer-and-whatsnew
 *   - settings-general-startup-mcp-and-updater
 *   - game-profiles-roi-and-autoswitch
 *   - dubbing-timeline-zoom-lanes-and-filters
 *   - subtitles-dialogs-resume-delete-and-replace
 *   - settings-model-center-modals-and-dragdrop
 *   - a11y-tablist-arialive-and-focus-trap
 *   - cross-tab-errors-recovery-and-history-edges
 *   - locales-ar-rtl-and-compact-new-surfaces
 *   - benchmarks-hud-stability-labs
 *   - benchmarks-overlay-and-liverunner
 *   - benchmarks-corpus-speech-arena-labs
 *   - benchmarks-advisor-header-and-drilldown
 *   - audiobooks-toolbar-export-and-ai-edges
 *   - dragdrop-and-file-error-guards
 *   - subtitles-extract-and-manual-a11y
 *   - settings-engine-tests-and-modals
 *   - forms-validation-and-edge-inputs
 *   - light-theme-contrast-and-rtl-new-loops
 *   - keyboard-a11y-and-cross-tab-workflows
 *
 * Usage:
 *   npm run test:e2e
 *   E2E_BASE_URL=http://127.0.0.1:3000 node scripts/e2e-smoke.mjs --spec=windows-and-csp
 *   node scripts/e2e-smoke.mjs --list
 */

import process from 'node:process';
import { closeAllActiveSessions, runPlaywrightSpec } from './e2e/runner.mjs';
import { spec as ocrAndBatchSpec } from './e2e/specs/ocr-and-batch.mjs';
import { spec as subtitlesAndDubbingSpec } from './e2e/specs/subtitles-and-dubbing.mjs';
import { spec as audiobooksSpec } from './e2e/specs/audiobooks.mjs';
import { spec as historyChatBenchmarksSpec } from './e2e/specs/history-chat-benchmarks.mjs';
import { spec as settingsAndModalsSpec } from './e2e/specs/settings-and-modals.mjs';
import { buildWindowsAndCspSpec } from './e2e/specs/windows-and-csp.mjs';
import { spec as localesPersistenceErrorsSpec } from './e2e/specs/locales-persistence-errors.mjs';
import { spec as rtlViewsAuditSpec } from './e2e/specs/rtl-views-audit.mjs';
import { spec as shortcutsAndAltgrSpec } from './e2e/specs/shortcuts-and-altgr.mjs';
import { spec as commandPaletteAndLogsSpec } from './e2e/specs/command-palette-and-logs.mjs';
import { spec as benchmarksInteractiveSpec } from './e2e/specs/benchmarks-interactive.mjs';
import { spec as responsiveAndA11ySpec } from './e2e/specs/responsive-and-a11y.mjs';
import { spec as videoMuxAndOcrModesSpec } from './e2e/specs/video-mux-and-ocr-modes.mjs';
import { spec as audiobooksAiAndGuardSpec } from './e2e/specs/audiobooks-ai-and-guard.mjs';
import { spec as settingsAllTabsAuditSpec } from './e2e/specs/settings-all-tabs-audit.mjs';
import { spec as i18n4LocaleSmokeSpec } from './e2e/specs/i18n-4locale-smoke.mjs';
import { spec as subtitlesTimeshiftAndToolsSpec } from './e2e/specs/subtitles-timeshift-and-tools.mjs';
import { spec as themesAndAppearanceSpec } from './e2e/specs/themes-and-appearance.mjs';
import { spec as historyCrossModuleAndEmptySpec } from './e2e/specs/history-cross-module-and-empty.mjs';
import { spec as audiobooksChapterLifecycleSpec } from './e2e/specs/audiobooks-chapter-lifecycle.mjs';
import { spec as dubbingAssetsAndOfflineSpec } from './e2e/specs/dubbing-assets-and-offline.mjs';
import { spec as tmAndSubtitleSettingsSpec } from './e2e/specs/tm-and-subtitle-settings.mjs';
import { spec as subtitlesDialogsDeepSpec } from './e2e/specs/subtitles-dialogs-deep.mjs';
import { spec as modelCenterAndScaffoldSpec } from './e2e/specs/model-center-and-scaffold.mjs';
import { spec as chatThreadsAndHistoryLightboxSpec } from './e2e/specs/chat-threads-and-history-lightbox.mjs';
import { spec as ttsVoiceProfilesAndRuntimeSpec } from './e2e/specs/tts-voice-profiles-and-runtime.mjs';
import { spec as localesPlDeDeepAuditSpec } from './e2e/specs/locales-pl-de-deep-audit.mjs';
import { spec as subtitlesQaAndCleanupSpec } from './e2e/specs/subtitles-qa-and-cleanup.mjs';
import { spec as ocrFailoverAndRollingContextSpec } from './e2e/specs/ocr-failover-and-rolling-context.mjs';
import { spec as benchmarksLabsAndArenaSpec } from './e2e/specs/benchmarks-labs-and-arena.mjs';
import { spec as benchmarksInspectorAndPendingSpec } from './e2e/specs/benchmarks-inspector-and-pending.mjs';
import { spec as speechRecordingsAndQuickGlossarySpec } from './e2e/specs/speech-recordings-and-quick-glossary.mjs';
import { spec as audiobooksMetadataAndBatchSpec } from './e2e/specs/audiobooks-metadata-and-batch.mjs';
import { spec as settingsBackupAndTmEdgesSpec } from './e2e/specs/settings-backup-and-tm-edges.mjs';
import { spec as ttsAudiocppAndSubtitleMuxSpec } from './e2e/specs/tts-audiocpp-and-subtitle-mux.mjs';
import { spec as subtitlesManualMismatchAndExportSpec } from './e2e/specs/subtitles-manual-mismatch-and-export.mjs';
import { spec as ocrBatchSortAndHookerSpec } from './e2e/specs/ocr-batch-sort-and-hooker.mjs';
import { spec as pluginsMarketplaceAndTestsSpec } from './e2e/specs/plugins-marketplace-and-tests.mjs';
import { spec as benchmarksSnapshotDiffAndExportSpec } from './e2e/specs/benchmarks-snapshot-diff-and-export.mjs';
import { spec as rtlInteractiveModalsSpec } from './e2e/specs/rtl-interactive-modals.mjs';
import { spec as a11yFocusEscapeAuditSpec } from './e2e/specs/a11y-focus-escape-audit.mjs';
import { spec as crossTabStateAndErrorsSpec } from './e2e/specs/cross-tab-state-and-errors.mjs';
import { spec as responsiveCompactModalsSpec } from './e2e/specs/responsive-compact-modals.mjs';
import { spec as audiobooksWorkspacesAndExportSpec } from './e2e/specs/audiobooks-workspaces-and-export.mjs';
import { spec as historyBatchAndFiltersSpec } from './e2e/specs/history-batch-and-filters.mjs';
import { spec as dubbingProfilesAndSpeakersSpec } from './e2e/specs/dubbing-profiles-and-speakers.mjs';
import { spec as settingsTranslationLlmOcrDeepSpec } from './e2e/specs/settings-translation-llm-ocr-deep.mjs';
import { spec as benchmarksAdvisorAndDrilldownSpec } from './e2e/specs/benchmarks-advisor-and-drilldown.mjs';
import { spec as benchmarksLabsDeepAndLiverunnerSpec } from './e2e/specs/benchmarks-labs-deep-and-liverunner.mjs';
import { spec as ocrTextClipboardAndSelectionSpec } from './e2e/specs/ocr-text-clipboard-and-selection.mjs';
import { spec as audiobooksNavSegmentsAndExportPresetsSpec } from './e2e/specs/audiobooks-nav-segments-and-export-presets.mjs';
import { spec as dubbingToolsAndVideoMuxSpec } from './e2e/specs/dubbing-tools-and-video-mux.mjs';
import { spec as subtitlesBulkpasteShiftFindUndoSpec } from './e2e/specs/subtitles-bulkpaste-shift-find-undo.mjs';
import { spec as settingsGlossaryCleanupFileImportSpec } from './e2e/specs/settings-glossary-cleanup-file-import.mjs';
import { spec as overlayInspectorAndSnapshotUploadSpec } from './e2e/specs/overlay-inspector-and-snapshot-upload.mjs';
import { spec as languagePresetsAndRtlNewModalsSpec } from './e2e/specs/language-presets-and-rtl-new-modals.mjs';
import { spec as modelCenterFoldersChecksAndAudiobookImportSpec } from './e2e/specs/model-center-folders-checks-and-audiobook-import.mjs';
import { spec as subtitlesDualExportManualAndTmCrudSpec } from './e2e/specs/subtitles-dual-export-manual-and-tm-crud.mjs';
import { spec as dubbingTimingQaAndVideoExtractSpec } from './e2e/specs/dubbing-timing-qa-and-video-extract.mjs';
import { spec as pluginsDropzoneFilterAndInteractiveTestSpec } from './e2e/specs/plugins-dropzone-filter-and-interactive-test.mjs';
import { spec as pronunciationLexiconAndAudiobookPlayerSpec } from './e2e/specs/pronunciation-lexicon-and-audiobook-player.mjs';
import { spec as modelCenterCacheInventoryAndRuntimeSpec } from './e2e/specs/model-center-cache-inventory-and-runtime.mjs';
import { spec as ocrEnginePoolAndModesSpec } from './e2e/specs/ocr-engine-pool-and-modes.mjs';
import { spec as benchmarksTrendsMatrixAndPolishTtsSpec } from './e2e/specs/benchmarks-trends-matrix-and-polish-tts.mjs';
import { spec as speechSettingsAndTtsAdvancedRuntimeSpec } from './e2e/specs/speech-settings-and-tts-advanced-runtime.mjs';
import { spec as chatActionsAndSubtitleTimeshiftQueueSpec } from './e2e/specs/chat-actions-and-subtitle-timeshift-queue.mjs';
import { buildWindowsDeepEdgeCasesSpec } from './e2e/specs/windows-deep-edge-cases-and-csp.mjs';
import { spec as keyboardOnboardingPaletteAndContextSpec } from './e2e/specs/keyboard-onboarding-palette-and-context.mjs';
import { spec as rtlArAndCompactRemainingSurfacesSpec } from './e2e/specs/rtl-ar-and-compact-remaining-surfaces.mjs';
import { spec as ocrMultiDiffAndAnticheatSpec } from './e2e/specs/ocr-multi-diff-and-anticheat.mjs';
import { spec as pluginConfigRendererAndTestsSpec } from './e2e/specs/plugin-config-renderer-and-tests.mjs';
import { spec as globalCapsuleMiniplayerAndWhatsnewSpec } from './e2e/specs/global-capsule-miniplayer-and-whatsnew.mjs';
import { spec as settingsGeneralStartupMcpAndUpdaterSpec } from './e2e/specs/settings-general-startup-mcp-and-updater.mjs';
import { spec as gameProfilesRoiAndAutoswitchSpec } from './e2e/specs/game-profiles-roi-and-autoswitch.mjs';
import { spec as dubbingTimelineZoomLanesAndFiltersSpec } from './e2e/specs/dubbing-timeline-zoom-lanes-and-filters.mjs';
import { spec as subtitlesDialogsResumeDeleteAndReplaceSpec } from './e2e/specs/subtitles-dialogs-resume-delete-and-replace.mjs';
import { spec as settingsModelCenterModalsAndDragdropSpec } from './e2e/specs/settings-model-center-modals-and-dragdrop.mjs';
import { spec as a11yTablistArialiveAndFocusTrapSpec } from './e2e/specs/a11y-tablist-arialive-and-focus-trap.mjs';
import { spec as crossTabErrorsRecoveryAndHistoryEdgesSpec } from './e2e/specs/cross-tab-errors-recovery-and-history-edges.mjs';
import { spec as localesArRtlAndCompactNewSurfacesSpec } from './e2e/specs/locales-ar-rtl-and-compact-new-surfaces.mjs';
import { spec as benchmarksHudStabilityLabsSpec } from './e2e/specs/benchmarks-hud-stability-labs.mjs';
import { spec as benchmarksOverlayAndLiverunnerSpec } from './e2e/specs/benchmarks-overlay-and-liverunner.mjs';
import { spec as benchmarksCorpusSpeechArenaLabsSpec } from './e2e/specs/benchmarks-corpus-speech-arena-labs.mjs';
import { spec as benchmarksAdvisorHeaderAndDrilldownSpec } from './e2e/specs/benchmarks-advisor-header-and-drilldown.mjs';
import { spec as audiobooksToolbarExportAndAiEdgesSpec } from './e2e/specs/audiobooks-toolbar-export-and-ai-edges.mjs';
import { spec as dragdropAndFileErrorGuardsSpec } from './e2e/specs/dragdrop-and-file-error-guards.mjs';
import { spec as subtitlesExtractAndManualA11ySpec } from './e2e/specs/subtitles-extract-and-manual-a11y.mjs';
import { spec as settingsEngineTestsAndModalsSpec } from './e2e/specs/settings-engine-tests-and-modals.mjs';
import { spec as formsValidationAndEdgeInputsSpec } from './e2e/specs/forms-validation-and-edge-inputs.mjs';
import { spec as lightThemeContrastAndRtlNewLoopsSpec } from './e2e/specs/light-theme-contrast-and-rtl-new-loops.mjs';
import { spec as keyboardA11yAndCrossTabWorkflowsSpec } from './e2e/specs/keyboard-a11y-and-cross-tab-workflows.mjs';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const KEEP_SCREENSHOT = process.env.E2E_SCREENSHOT_PATH || '';

process.on('SIGINT', () => {
  closeAllActiveSessions();
  process.exit(130);
});
process.on('SIGTERM', () => {
  closeAllActiveSessions();
  process.exit(143);
});

function parseArgs(argv) {
  let listOnly = false;
  let specFilter = null;
  for (const arg of argv) {
    if (arg === '--list') {
      listOnly = true;
    } else if (arg.startsWith('--spec=')) {
      specFilter = arg
        .slice('--spec='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return { listOnly, specFilter };
}

async function main() {
  const allSpecs = [
    ocrAndBatchSpec,
    subtitlesAndDubbingSpec,
    audiobooksSpec,
    historyChatBenchmarksSpec,
    settingsAndModalsSpec,
    buildWindowsAndCspSpec(BASE_URL),
    localesPersistenceErrorsSpec,
    rtlViewsAuditSpec,
    shortcutsAndAltgrSpec,
    commandPaletteAndLogsSpec,
    benchmarksInteractiveSpec,
    responsiveAndA11ySpec,
    videoMuxAndOcrModesSpec,
    audiobooksAiAndGuardSpec,
    settingsAllTabsAuditSpec,
    i18n4LocaleSmokeSpec,
    subtitlesTimeshiftAndToolsSpec,
    themesAndAppearanceSpec,
    historyCrossModuleAndEmptySpec,
    audiobooksChapterLifecycleSpec,
    dubbingAssetsAndOfflineSpec,
    tmAndSubtitleSettingsSpec,
    subtitlesDialogsDeepSpec,
    modelCenterAndScaffoldSpec,
    chatThreadsAndHistoryLightboxSpec,
    ttsVoiceProfilesAndRuntimeSpec,
    localesPlDeDeepAuditSpec,
    subtitlesQaAndCleanupSpec,
    ocrFailoverAndRollingContextSpec,
    benchmarksLabsAndArenaSpec,
    benchmarksInspectorAndPendingSpec,
    speechRecordingsAndQuickGlossarySpec,
    audiobooksMetadataAndBatchSpec,
    settingsBackupAndTmEdgesSpec,
    ttsAudiocppAndSubtitleMuxSpec,
    subtitlesManualMismatchAndExportSpec,
    ocrBatchSortAndHookerSpec,
    pluginsMarketplaceAndTestsSpec,
    benchmarksSnapshotDiffAndExportSpec,
    rtlInteractiveModalsSpec,
    a11yFocusEscapeAuditSpec,
    crossTabStateAndErrorsSpec,
    responsiveCompactModalsSpec,
    audiobooksWorkspacesAndExportSpec,
    historyBatchAndFiltersSpec,
    dubbingProfilesAndSpeakersSpec,
    settingsTranslationLlmOcrDeepSpec,
    benchmarksAdvisorAndDrilldownSpec,
    benchmarksLabsDeepAndLiverunnerSpec,
    ocrTextClipboardAndSelectionSpec,
    audiobooksNavSegmentsAndExportPresetsSpec,
    dubbingToolsAndVideoMuxSpec,
    subtitlesBulkpasteShiftFindUndoSpec,
    settingsGlossaryCleanupFileImportSpec,
    overlayInspectorAndSnapshotUploadSpec,
    languagePresetsAndRtlNewModalsSpec,
    modelCenterFoldersChecksAndAudiobookImportSpec,
    subtitlesDualExportManualAndTmCrudSpec,
    dubbingTimingQaAndVideoExtractSpec,
    pluginsDropzoneFilterAndInteractiveTestSpec,
    pronunciationLexiconAndAudiobookPlayerSpec,
    modelCenterCacheInventoryAndRuntimeSpec,
    ocrEnginePoolAndModesSpec,
    benchmarksTrendsMatrixAndPolishTtsSpec,
    speechSettingsAndTtsAdvancedRuntimeSpec,
    chatActionsAndSubtitleTimeshiftQueueSpec,
    buildWindowsDeepEdgeCasesSpec(BASE_URL),
    keyboardOnboardingPaletteAndContextSpec,
    rtlArAndCompactRemainingSurfacesSpec,
    ocrMultiDiffAndAnticheatSpec,
    pluginConfigRendererAndTestsSpec,
    globalCapsuleMiniplayerAndWhatsnewSpec,
    settingsGeneralStartupMcpAndUpdaterSpec,
    gameProfilesRoiAndAutoswitchSpec,
    dubbingTimelineZoomLanesAndFiltersSpec,
    subtitlesDialogsResumeDeleteAndReplaceSpec,
    settingsModelCenterModalsAndDragdropSpec,
    a11yTablistArialiveAndFocusTrapSpec,
    crossTabErrorsRecoveryAndHistoryEdgesSpec,
    localesArRtlAndCompactNewSurfacesSpec,
    benchmarksHudStabilityLabsSpec,
    benchmarksOverlayAndLiverunnerSpec,
    benchmarksCorpusSpeechArenaLabsSpec,
    benchmarksAdvisorHeaderAndDrilldownSpec,
    audiobooksToolbarExportAndAiEdgesSpec,
    dragdropAndFileErrorGuardsSpec,
    subtitlesExtractAndManualA11ySpec,
    settingsEngineTestsAndModalsSpec,
    formsValidationAndEdgeInputsSpec,
    lightThemeContrastAndRtlNewLoopsSpec,
    keyboardA11yAndCrossTabWorkflowsSpec,
  ];

  const { listOnly, specFilter } = parseArgs(process.argv.slice(2));
  if (listOnly) {
    for (const s of allSpecs) {
      console.log(`${s.name}: ${s.description}`);
    }
    return;
  }

  const selected = specFilter
    ? allSpecs.filter((s) => specFilter.includes(s.name))
    : allSpecs;

  if (selected.length === 0) {
    const names = allSpecs.map((s) => s.name).join(', ');
    throw new Error(`No specs matched --spec=${specFilter?.join(',')}. Available: ${names}`);
  }

  console.log(`🚀 Visiglot Modular E2E Suite (${selected.length} specs) against ${BASE_URL}`);
  const results = [];

  for (let i = 0; i < selected.length; i++) {
    const spec = selected[i];
    const isLast = i === selected.length - 1;
    console.log(`\n▶ [${i + 1}/${selected.length}] ${spec.name} — ${spec.description}`);
    const result = await runPlaywrightSpec({
      name: spec.name,
      baseUrl: BASE_URL,
      body: spec.buildBody(),
      preambleOptions: spec.preambleOptions,
      screenshotPath: isLast ? KEEP_SCREENSHOT : '',
    });
    results.push(result);
    console.log(result.output);
    if (isLast && KEEP_SCREENSHOT) {
      console.log(`📸 Saved final E2E screenshot to ${KEEP_SCREENSHOT}`);
    }
    console.log(`✅ ${spec.name} PASSED (${(result.durationMs / 1000).toFixed(1)}s)`);
  }

  const totalSec = (results.reduce((acc, r) => acc + r.durationMs, 0) / 1000).toFixed(1);
  console.log(`\n✅ All ${results.length} Visiglot E2E specs PASSED in ${totalSec}s with 0 errors/CSP violations.`);
}

main().catch((err) => {
  closeAllActiveSessions();
  console.error('❌ Visiglot E2E Suite FAILED:\n', err.message || err);
  process.exit(1);
});
