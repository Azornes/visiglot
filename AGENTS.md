# Project Agent Instructions - Visiglot

High-performance desktop app for screen OCR, live translation, and subtitle processing.
- **Stack**: Tauri 2 (Rust, `src-tauri/`) + React 19 (TypeScript, Vite 8, TailwindCSS v4, Lucide Icons, Oxlint, `src/`).

## Commands & Verification

Always run verification before committing:
- **Rust Fast Test & Check (~0.05s)**:
  `cargo test --manifest-path src-tauri/Cargo.toml --lib`
  `cargo check --manifest-path src-tauri/Cargo.toml`
  `cargo clippy --manifest-path src-tauri/Cargo.toml`
- **Frontend Test, Lint & Build (~2.5s)**:
  `npm test && npm run lint && npm run build` (`lint` runs `oxlint --deny-warnings` — 0 warnings enforced; `test` includes `shared-ui`, strict 4-locale i18n parity/leak checks, and all Node unit test suites)
- **Automated E2E UI Smoke Test (Chromium via `playwright-cli`)**:
  `npm run test:e2e` (against running dev server at `E2E_BASE_URL`, default `http://localhost:3000`; verifies boot, OCR Translator Single/Multi & Presets modal, Subtitles EN i18n, History search/filter/pin, AI Assistant Chat, Benchmarks Diff/Markdown/Trends sparklines, Settings Backup & Restore and extracted tabs, Arabic `ar` RTL layout & bounds, and theme toggle with 0 console/page errors)
- **Dev / Release**:
  `npm run tauri dev` | `npm run tauri build` | `cargo build --manifest-path src-tauri/Cargo.toml [--release]`
- **Launchers (Human CLI/GUI)**: `START_MENU.bat [dev|build|test|diag|clean]` and `START_DEV_GUI.bat`.

## Git Policy
- **ALWAYS commit and push automatically** upon completing any final code change, feature, fix, or refactor after passing verification — **do NOT leave completed work uncommitted or unpushed, and do NOT wait for the user to ask**.
- Make atomic, incremental commits using Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`).
- Stage only files belonging to your task (never run blind `git add -A` if unrelated user changes exist in the working tree).
- **Push order**: If `src/shared-ui/` was modified, commit and push `src/shared-ui` (`origin main` + tags if released) **first**, then commit the updated submodule pointer & app changes and push the main repo (`origin master`).
- **Gate**: Run `npm test && npm run lint && npm run build` (and `cargo test --manifest-path src-tauri/Cargo.toml --lib` when Rust files changed) and verify all pass before committing and pushing.
- **Exceptions (do not commit/push)**: only when the user explicitly asks not to commit or push, or when the verification gate fails.

## Architecture & File Map

### Frontend (`src/`)
- **Entry & Routing**: `main.tsx` (`RootRouter` dispatches `?window=game-hud|quick-popup`), `App.tsx` (wrapped in `AppErrorBoundary` + `AppShell` + `TopNavigation` + `useTabHistory`; tabs: OCR, Subtitles, Chat, History, Benchmarks, Settings), `windows/` (`GameHudWindow.tsx`, `QuickPopupWindow.tsx`).
- **Shared GUI Submodule (`src/shared-ui/`)**: Central reusable UI layer (`AppShell`, `SidebarFooterActions`, `TopNavigation`, `SettingsLayout`, `AppearanceSettingsSection`, `LanguageSettingsSection`, `HotkeysSettingsSection`, `DiagnosticsSettingsSection`, `AboutSettingsSection`, `QuickJumpModal`, `LogViewerModal`, `Modal`, `ConfirmModal`, `EmptyState`, `Switch`, `SecretInput`, `HotkeyRecorder`, `SearchableSelect`, `CollapsibleCard`, `DropzoneCard`, `CopyButton`, `HelpTip`, `PathInput`, `PixelNumberInput`, `ProgressBar`, `ToastContainer`, `FlagIcons`, theme engine & shared locales).
- **IPC & Types**: `api/tauri.ts` (typed `invoke` wrappers), `api/tauriBrowserPolyfill.ts` (browser preview shim), `types/index.ts` (mirrors Rust serde structs: `AppSettings`, `SubtitleEntry`, `SubtitleProject`, `ChunkTranslationResponse`, etc.).
- **Components (`components/`)**:
  - `common/`: App-specific helpers (`EngineIcons`, `LanguageSelect`, `LanguagePresetsModal`, `MultiResultCard`, `TranslatorInfoCard`, `AppLogo`, plus thin re-exports of `shared-ui` primitives).
  - `ocr/`: `OcrView`, `OcrSourceCard`, `OcrProviderCard`, `ocrTaskQueue.ts`, `useOcrTaskQueue.ts`, `middleCards/` (`MiddleCardOcr`, `MiddleCardVoice`, `MiddleCardGameHook`, `MiddleCardClipboard`, `MiddleCardTextInput`), `ScreenSelectorModal`, `GameHudOverlay`, `QuickTranslatePopup`, `TextHookerModal`, `LanguagePresetsModal`.
  - `subtitles/`: `SubtitleView`, `SubtitleTableView` (virtualized), `QueuePanel`, `ManualInputDialog`, `FindDialog`, `ShiftLinesDialog`, `DualSubSettingsDialog`, `BulkPasteDialog`, `SubtitleProgressDialog`, `VideoExtractDialog`.
  - `benchmarks/`: `BenchmarkView` (header with Before-vs-After Snapshot Diff, Markdown Report & History/Trends triggers), `useBenchmarkRunner.ts`, `benchmarkApplyConfig.ts`, `AdvisorTab`, lazy `ChartsMatrixTab`, lazy `OverlayInspectorTab`, lazy `LiveRunnerTab`, lazy `EngineDrilldownModal`, lazy `SnapshotDiffModal` (`BenchmarkTrendsPanel` with SVG sparklines), `BenchmarkPendingCards`, `BenchmarkCharts`, `OverlayInspectorCanvas`, `BenchmarkTestButton`, `benchmarkPresentation.ts`, `scatterChartLayout.ts`, `podiumLayout.ts`.
  - `chat/`: `ChatView` | `history/`: `HistoryView`
  - `settings/`: `SettingsView`, `settingsPluginMetadata.ts`, `tabs/` (`GeneralSettingsTab` incl. JSON Backup & Restore, `SubtitlesSettingsTab`, `TranslationSettingsTab`, `LlmSettingsTab`, `OcrSettingsTab`, `SpeechSettingsTab`, `TtsSettingsTab`, `PluginsSettingsTab`), `MarketplaceView`, `NativePluginsCard`, `DynamicPluginsCard`.
- **Core Modules**: `layoutSolver.ts` (OffscreenCanvas 2D text metrics/inpainting solver), `i18n/` (`en.json`, `pl.json`, `de.json`, `ar.json` merged with `sharedLocales` via `createSharedI18n`), `services/` (`logger.ts`, `smartLineFilter.ts`, `subtitleOperations.ts`, `benchmarkEngine.ts`, `benchmarkScoring.ts`, `benchmarkCatalogData.ts`, `benchmarkMetrics.ts`, `benchmarkEnhancements.ts`, `benchmarkSnapshotDiff.ts`, `benchmarkHistory.ts`, `benchmarkInsights.ts`, `benchmarkAdvanced.ts`, `benchmarkExtendedLabs.ts`, `benchmarkPhase3Labs.ts`, `sceneCanvasRenderer.ts`), `utils/` (`themeEngine.ts`, `settingsBackup.ts`, `soundEffects.ts`, `shortcutHelper.ts`, `clipboard.ts`, `languages.ts`, `engineCategories.ts`, `pluginSchemas.ts`), `hooks/` (`useClipboard.ts`, `usePluginReloader.ts`, `useModelDownloader.ts`).
- **Build Chunking (`vite.config.ts`)**: Uses Rolldown `codeSplitting` groups (`vendor-react`, `vendor-i18n`, `vendor-lucide`, `benchmark-data`) to keep initial and lazy chunks well below 500 kB.

### Rust Backend (`src-tauri/`)
- **Core**: `src/main.rs`, `src/lib.rs` (plugins, `WEBVIEW2_FAST_ARGS`, window builders `get_or_create_quick_popup` / `get_or_create_game_hud`, IPC registration), `src/clipboard_watcher.rs` (`WM_CLIPBOARDUPDATE`).
- **Config & Commands**: `src/config/settings.rs` (`SettingsManager`, `AppSettings` & sub-configs), `src/commands/` (thin IPC handlers: `ocr_`, `translate_`, `subtitle_`, `settings_`, `speech_`, `tts_`, `log_`, `plugin_commands.rs`).
- **Engines**:
  - `src/ocr/`: `OcrEngineManager`, `cleaner.rs` (`clean_ocr_text`), `layout_engine.rs` (`finalize_layout_and_inpainting`), `color_analysis.rs`.
  - `src/translation/`: `TranslationManager`, `languages.rs`.
  - `src/subtitles/`: `ass_parser.rs`, `srt_parser.rs`, `chunk_manager.rs`, `merger.rs`, `ffmpeg.rs`, `prompts.rs`.
  - `src/screen/`: Windows GDI `capture.rs` and `snipping.rs`.
- **Plugins & Extensions**: `ocr_translator_sdk/` (frozen C-ABI traits: `OcrEngine`, `TranslatorEngine`, `SpeechEngine`, `PluginModule`), `src/plugins/` (`abi_stable` `.dll` loader & `auto_build.rs`), `crates/plugins/` (13 native `.dll` plugins), `src/dynamic_extensions/` (QuickJS runtime), `extensions/` (JS scrapers in `translators/` & `ocr/`).

## Strict Implementation Rules (DOs & DONTs)

1. **IPC & State (`src/api/tauri.ts`, `src/types/index.ts`, `src-tauri/src/commands/`)**
   - **NEVER** call raw `invoke('cmd')` in UI components. Register and type all IPC calls in `src/api/tauri.ts` using shared models from `src/types/index.ts`.
   - Keep `src-tauri/src/commands/` as thin adapters: validate args, read `State<'_, Arc<SettingsManager>>`, delegate to services, and return `Result<T, String>` via `.map_err(|e| e.to_string())`.

2. **Settings Persistence (`src-tauri/src/config/settings.rs`, `src/types/index.ts`)**
   - **NEVER** use ad-hoc `localStorage` for feature state. `AppSettings` (`ocr`, `translation`, `llm`, `subtitles`, `speech`, `tts`, `ui`, `disabled_plugins`) is the single source of truth.
   - To add a setting: (1) add field with serde default in `settings.rs`, (2) add to `src/types/index.ts`, (3) read/write via `api.getSettings()` / `api.saveSettings()`.

3. **Theming & UI Primitives (`src/shared-ui/`, `src/utils/themeEngine.ts`, `src/index.css`)**
   - **NEVER** hardcode Tailwind colors (`bg-zinc-900`, `text-white`, `#hex`). Support all 30+ Dark/Light presets and contrast levels (20–100%) using semantic CSS variables:
     - Bg: `bg-[var(--bg)]`, `bg-[var(--panel)]`, `bg-[var(--panel-hover)]`, `bg-[var(--control-bg)]`, `bg-[var(--topbar-bg)]`, `bg-[var(--bg-card)]`
     - Border: `border-[var(--border)]`, `border-[var(--border-strong)]`
     - Text: `text-[var(--fg)]`, `text-[var(--fg-dim)]`, `text-[var(--fg-heading)]`
     - Accent: `bg-[var(--accent)]`, `hover:bg-[var(--accent-hover)]`, `text-[var(--accent)]`
     - Status: `var(--c-working)`, `var(--c-processing)`, `var(--c-errored)`, `var(--c-new)`
   - Reuse UI primitives (`Modal`, `ConfirmModal`, `EmptyState`, `Switch`, `SecretInput`, `CollapsibleCard`, `SearchableSelect`, `CopyButton`, `HelpTip`, `HotkeyRecorder`) from `src/shared-ui`.

4. **Typography & Scaling (`src/index.css`)**
   - Use proportional pixel classes (`text-[10px]` to `text-[14px]`) scaled by `--ui-font-scale` (`ui_font_size`, default 14px).
   - Respect `--ui-font-family` and `--code-font-family` (bundled font: `Roboto Condensed` at `/fonts/roboto-condensed-latin-ext.woff2`).

5. **i18n & RTL (`src/i18n/locales/{en,pl,de,ar}.json`)**
   - **NEVER** hardcode user-facing strings in JSX. Use `const { t } = useTranslation();` and add every new key to **all 4 locale files** (`en`, `pl`, `de`, `ar`) with strict leaf-string, bidirectional `{{param}}`, and zero-Polish-leak parity (verified by `npm run test:i18n`).
   - Ensure layouts remain RTL-safe (`dir="rtl"` for Arabic) using flexbox/grid and logical properties instead of hardcoded left/right offsets.

6. **Logging & Audio Cues (`src/services/logger.ts`, `src/utils/soundEffects.ts`)**
   - **NEVER** use raw `console.log`/`console.error` for app logic. Use `logger.{info,warn,error,debug}(source, msg, details?)` (syncs to `LogViewerModal` and backend via `api.logClientMessage()`).
   - Trigger Web Audio cues via `soundEffects.{playShutterSound,playSuccessChime,playRecordStart,playRecordStop,playErrorTone}()` (auto-respects `settings.ui.sound_cues_enabled`).

7. **Hotkeys & Polish AltGr Guard (`src/utils/shortcutHelper.ts`)**
   - Always normalize shortcuts via `canonicalizeShortcut(raw)` (order: `Control` -> `Alt` -> `Shift` -> `Super` + Key) and use `HotkeyRecorder` in UI.
   - **NEVER** allow `Control+Alt+[A|C|E|L|N|O|S|X|Z]` collisions (breaks Polish `ą,ć,ę,ł,ń,ó,ś,ź,ż` via Windows AltGr). Always validate with `getPolishDiacriticConflict(shortcut)`.

8. **Clipboard & Loop Prevention (`src/hooks/useClipboard.ts`, `src-tauri/src/clipboard_watcher.rs`)**
   - Use `useClipboard()` (`copy(text, id)`, `isCopied(id)`) in React, or `writeTextToClipboard` / `readTextFromClipboard` (`src/utils/clipboard.ts`).
   - **CRITICAL**: Whenever copying text programmatically, call `clipboard_watcher.set_last_text(text)` so the native `WM_CLIPBOARDUPDATE` listener does not re-trigger an infinite translation loop.

9. **Multi-Window & GDI Resource Safety (`src-tauri/src/screen/capture.rs`, `src/windows/`)**
   - Secondary windows (`game-hud`, `quick-popup`) use `WEBVIEW2_FAST_ARGS`, borderless decorations, `bg-transparent-hud`, and clean up DOM on unmount.
   - **CRITICAL**: In `screen/capture.rs`, every Win32 GDI handle (`CreateCompatibleDC`, `CreateCompatibleBitmap`) MUST be freed via `ReleaseDC`, `DeleteDC`, or `DeleteObject` to prevent handle leaks and freezes.

10. **Subtitles, OCR & Plugins**
    - **Subtitles**: Filter lines with `shouldSkipLineTranslation(rawText, targetLang)`. Preserve microsecond timestamps (`00:00:00,000` SRT / `0:00:00.00` ASS), ASS tags (`{\an8}`), numbered batch markers (`1.`, `2.`), and `.progress.json` recovery files. Use `shiftTranslationsByIndices` / `shiftTranslationsRange` (`subtitleOperations.ts`) for alignment.
    - **OCR & Inpainting**: Strip noise via `clean_ocr_text` (`cleaner.rs`), generate patches via `finalize_layout_and_inpainting` (`layout_engine.rs`), and fit text via `layoutSolver.ts` (`fontStretchPct`, `getTopTrimOffsetPx`).
    - **Languages & Engines**: Normalize ISO codes with `normalizeLanguageCode(code)` (`src/utils/languages.ts`) and group UI dropdowns with `buildTranslationSelectGroups` (`src/utils/engineCategories.ts`).

11. **Shared GUI Submodule (`src/shared-ui/`)**
    - **READ `src/shared-ui/AGENT_RULES.md` BEFORE editing anything inside `src/shared-ui/`**.
    - Keep `src/shared-ui/` strictly presentational (`dumb UI`), backwards-compatible (Additive-Only props/styles/locales), and limited to the frozen `peerDependencies` allowlist in `src/shared-ui/package.json`.
    - Run `npm --prefix src/shared-ui test` (boundaries, i18n parity, and unit tests) alongside `npm test && npm run lint && npm run build` whenever updating the submodule.