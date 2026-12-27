# Project Agent Instructions - Visiglot

High-performance desktop app for screen OCR, live translation, subtitle/dubbing studio, and multi-voice audiobooks.
- **Stack**: Tauri 2 (Rust, `src-tauri/`) + React 19 (TypeScript, Vite 8, TailwindCSS v4, Lucide Icons, Oxlint, `src/`) + zero-Python `audio.cpp` v0.9.9 GGUF runtime.

## Commands & Verification

Always run verification before committing:
- **Rust Fast Test & Check (~0.05s)**:
  `cargo test --manifest-path src-tauri/Cargo.toml --lib`
  `cargo check --manifest-path src-tauri/Cargo.toml`
  `cargo clippy --manifest-path src-tauri/Cargo.toml`
- **Frontend Test, Lint & Build (~2.5s)**:
  `npm test && npm run lint && npm run build` (`lint` runs `oxlint --deny-warnings` — 0 warnings enforced; `test` includes `shared-ui`, strict 4-locale i18n parity/leak checks, and all Node unit test suites)
- **Automated E2E UI Smoke Test (Chromium via `playwright-cli`)**:
  `npm run test:e2e` (runs 7 isolated specs from `scripts/e2e/specs/` via `scripts/e2e/runner.mjs` against `E2E_BASE_URL`, default `http://localhost:3000`: `ocr-and-batch`, `subtitles-and-dubbing`, `audiobooks`, `history-chat-benchmarks`, `settings-and-modals`, `windows-and-csp` checking exact production CSP from `src-tauri/tauri.conf.json` + all 3 secondary windows, and `locales-persistence-errors`; supports `--list` and `--spec=<name[,name]>`; optional real Windows WebView2 smoke test lives in `.github/workflows/e2e-desktop.yml` / `scripts/e2e-desktop-smoke.mjs`)
- **Dev / Preview / Release**:
  - `npm run dev` — Vite dev server on `0.0.0.0` with automatic port resolution (`VITE_PORT` in Tauri > automatic `3000` in Google AI Studio > `PORT` > default local `5173` for Tauri `devUrl: http://127.0.0.1:5173`).
  - `npm run preview` — serves production `dist/` on `0.0.0.0` using the same dynamic port resolution.
  - `npm run tauri dev` | `npm run tauri build` | `cargo build --manifest-path src-tauri/Cargo.toml [--release]`
- **GitHub Push & Status (`scripts/push-github.sh`)**:
  - `bash scripts/push-github.sh --status` — fast pre-commit overview (`safe.directory`, local `.git/info/exclude`, `TOKEN_STATUS`, last-commit author, main repo & submodule `git status -sb`).
  - `bash scripts/push-github.sh --dry-run` — run all token & secret-hygiene checks without pushing.
  - `bash scripts/push-github.sh` — verify zero secret leaks, push ahead submodules first, then push main repo and print final verification.
- **Launchers (Human CLI/GUI)**: `START_MENU.bat [dev|build|test|diag|clean]` and `START_DEV_GUI.bat`.

## Git Policy (Mandatory Auto-Commit & Auto-Push via `scripts/push-github.sh`)

After **every** verified and working code modification, bug fix, refactoring, or new feature — once all quality gates pass — the AI agent **MUST automatically commit and push** (do **NOT** leave completed work uncommitted or unpushed, and do **NOT** wait for the user to ask):

1. **Pre-commit inspection via `scripts/push-github.sh --status`**:
   - Run `bash scripts/push-github.sh --status` (or `& "C:\Program Files\Git\bin\bash.exe" scripts/push-github.sh --status` on Windows pwsh).
   - The script automatically checks for `github_token.local.txt` first, and if absent/empty on local developer environments, seamlessly falls back to `gh auth token` (GitHub CLI).
   - If `TOKEN_STATUS=NEED_TOKEN` (or exit code `2`) and `gh` is not authenticated, **STOP** and ask the user to paste their token into `github_token.local.txt` (`GITHUB_SECRET=...`) or authenticate via `gh auth login`. **NEVER** bypass the script, paste tokens in commands/responses, or delete `github_token.local.txt`.
2. **Selective staging (NEVER blind `git add .` or `git add -A`)**:
   - Stage only files belonging to your task. Always exclude environment & AI Studio artifacts: `metadata.json`, `bun.lock`, `public/assets/`, `.playwright-cli/`, `.aistudio/`, and `github_token.local.txt`.
   - Do **NOT** add `github_token.local.txt` permanently to `.gitignore` — `scripts/push-github.sh` manages it locally via `.git/info/exclude` and aborts if it is ever tracked in the git index.
3. **Commit & push in a single shell command (submodules first, then main repo)**:
   - Commit using **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `perf:`, `docs:`, `chore:`, `test:`) with one-shot author flags `-c user.name="$AUTHOR_NAME" -c user.email="$AUTHOR_EMAIL"` taken from the last commit, then run `bash scripts/push-github.sh`:
     - **If intentional changes were made inside a submodule (`src/shared-ui`)**: commit inside the submodule first, then stage the updated submodule pointer (`git add src/shared-ui`) along with the remaining main-repo changes.
     - If `src/shared-ui` was **not** intentionally modified, `git -C src/shared-ui status --short` MUST remain empty (`scripts/push-github.sh` automatically skips clean submodules).
   - `bash scripts/push-github.sh` verifies zero secret leaks (`ghp_` / `github_pat_`) in `.git/config`, `.gitmodules`, and unpushed diffs, pushes ahead submodules first (to their active/configured branch), then pushes the main repository (`master`) and prints final verification.
   - Always use `bash scripts/push-github.sh` for pushing (never manual `git push` with an embedded token).
4. **Strict quality gate — NEVER push unverified code**:
   - No commit or push is allowed if `npm test`, `npm run lint` (`oxlint --deny-warnings`), `tsc --noEmit` / `npm run build`, or (when Rust files changed) `cargo test --manifest-path src-tauri/Cargo.toml --lib` report errors.
5. **Exceptions**: Skip commit/push **only** when the user explicitly requests not to commit/push, or when a verification gate fails.

## Google AI Studio Live Preview & Workspace Sync

When operating inside **Google AI Studio** (`DISABLE_HMR=true`, `APP_URL` present, or working directory `/app/applet`):

- **ALWAYS load/sync this repository directly into the active workspace root (`/app/applet`)** — **NEVER** into `/tmp/` or a nested subdirectory — so the AI Studio live preview panel immediately serves Visiglot on port `3000`.
- **Standard token-safe AI Studio startup sequence** (reads `GITHUB_SECRET` strictly inside bash from local `github_token.local.txt`, never passing raw tokens in chat or `.git/config`; note: `Azornes/visiglot` default branch is `master`, submodule `src/shared-ui` tracks `main`):
  ```bash
  set -euo pipefail
  git init -b master
  git config --global --add safe.directory "$(pwd)"
  mkdir -p .git/info
  grep -qxF 'github_token.local.txt' .git/info/exclude 2>/dev/null || echo 'github_token.local.txt' >> .git/info/exclude
  git remote add origin https://github.com/Azornes/visiglot.git 2>/dev/null || git remote set-url origin https://github.com/Azornes/visiglot.git
  GITHUB_SECRET="$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?GITHUB_SECRET[[:space:]]*=[[:space:]]*["'\'']?([^"'\''[:space:]]+)["'\'']?[[:space:]]*$/\2/p' github_token.local.txt | head -n 1)"
  test -n "$GITHUB_SECRET" || { echo "NEED_TOKEN: paste GITHUB_SECRET=... into github_token.local.txt"; exit 2; }
  GIT_TERMINAL_PROMPT=0 git -c "url.https://x-access-token:${GITHUB_SECRET}@github.com/.insteadOf=https://github.com/" fetch origin master
  git checkout -f -B master origin/master
  GIT_TERMINAL_PROMPT=0 git -c "url.https://x-access-token:${GITHUB_SECRET}@github.com/.insteadOf=https://github.com/" submodule update --init --recursive
  npm install
  # Then restart the dev server (`restart_dev_server`) so AI Studio serves Visiglot live on http://localhost:3000
  ```
- **All subsequent pushes**: use exclusively `bash scripts/push-github.sh` (never manual `git push` with a token).
- **Strict rules for AI Studio compatibility & secrets hygiene**:
  - **NEVER** hardcode `--port=...` (including `--port=3000`) in `package.json` or hardcode port `3000` unconditionally in `vite.config.ts` — always preserve `resolveDevPort()` (`VITE_PORT` > automatic `3000` in AI Studio > `PORT` > `5173` locally for Tauri).
  - **NEVER** store, commit, or print a GitHub PAT/token in `.git/config`, `.gitmodules`, `AGENTS.md`, agent responses, or any tracked file. Always keep `origin` clean (`https://github.com/Azornes/visiglot.git`).
  - Keep `.aistudio/` and `.playwright-cli/` ignored in `.gitignore` so container artifacts are never committed.


## Architecture & File Map

### Frontend (`src/`)
- **Entry & Routing**: `main.tsx` (`RootRouter` dispatches `?window=game-hud|quick-popup|dictation-overlay`), `App.tsx` (wrapped in `AppErrorBoundary` + `AppShell` + `TopNavigation` + `GlobalTaskCapsule` + `useTabHistory`; tabs: OCR, Subtitles, Audiobooks, Chat, History, Benchmarks, Settings), `windows/` (`GameHudWindow.tsx`, `QuickPopupWindow.tsx`, `DictationOverlayWindow.tsx`).
- **Shared GUI Submodule (`src/shared-ui/`)**: Central reusable UI layer (`AppShell`, `SidebarFooterActions`, `TopNavigation`, `SettingsLayout`, `AppearanceSettingsSection`, `LanguageSettingsSection`, `HotkeysSettingsSection`, `DiagnosticsSettingsSection`, `AboutSettingsSection`, `QuickJumpModal`, `LogViewerModal`, `Modal`, `ConfirmModal`, `EmptyState`, `Switch`, `SecretInput`, `HotkeyRecorder`, `SearchableSelect`, `CollapsibleCard`, `DropzoneCard`, `CopyButton`, `HelpTip`, `PathInput`, `PixelNumberInput`, `ProgressBar`, `ToastContainer`, `FlagIcons`, theme engine & shared locales).
- **IPC & Types**: `api/tauri.ts` (typed `invoke` wrappers), `api/tauriBrowserPolyfill.ts` (browser preview shim), `types/index.ts` (mirrors Rust serde structs: `AppSettings`, `SubtitleEntry`, `SubtitleProject`, `ChunkTranslationResponse`, etc.).
- **Components (`components/`)**:
  - `common/`: App-specific helpers (`EngineIcons`, `LanguageSelect`, `LanguagePresetsModal`, `MultiResultCard`, `TranslatorInfoCard`, `AppLogo`, plus thin re-exports of `shared-ui` primitives).
  - `ocr/`: `OcrView`, `OcrSourceCard`, `OcrProviderCard`, `ocrTaskQueue.ts`, `useOcrTaskQueue.ts`, `middleCards/` (`MiddleCardOcr`, `MiddleCardVoice`, `MiddleCardGameHook`, `MiddleCardClipboard`, `MiddleCardTextInput`), `ScreenSelectorModal`, `GameHudOverlay`, `QuickTranslatePopup`, `TextHookerModal`, `LanguagePresetsModal`.
  - `subtitles/`: `SubtitleView`, `SubtitleTableView` (virtualized), `DubbingStudioPanel`, `DubbingTimeline` (pure-Rust `.dat` waveform peaks), `DubbingAssetsModal` (5.1 `FC`, `MossFormer2`, `DBS`/`RoFormer`/`DialogueSidon2` M&E separation, `Overtone` 48 kHz restore, `WeSpeaker`/`ReDimNet2+` timbre similarity), `DubbingQualityReviewModal`, `DubbingTimingAssistantModal`, `VideoExportMuxView` (`>1.8×` speedup warning), `QueuePanel`, `ManualInputDialog`, `FindDialog`, `ShiftLinesDialog`, `DualSubSettingsDialog`, `BulkPasteDialog`, `SubtitleProgressDialog`, `VideoExtractDialog`.
  - `audiobooks/`: `AudiobookView` (Workspaces `Full`/`Script`/`QA`, Undo/Redo, Find/Replace), `AudiobookChaptersSidebar`, `AudiobookSegmentList` (DSP badges, `AudioSpectrogramPreview` FFT, range regen, A/B takes), `AudiobookAiModal` (multi-window full-book character roster, VoiceDesign Persona Generation), `AudiobookExportModal` (M4B, EPUB3 read-along SMIL, Audacity ZIP, Video Book MP4, ACX/YouTube/Podcast/Archive presets, `commercial_safe_mode` guard), `AudiobookMiniPlayer`, `useAudiobookQueue` (LLM VRAM unload, cyclic `audio.cpp` restart, ASR seed retry).
  - `benchmarks/`: `BenchmarkView`, `useBenchmarkRunner.ts`, `benchmarkApplyConfig.ts`, `AdvisorTab` (incl. `PolishTtsCatalogCard` real local PL TTS runner), lazy `ChartsMatrixTab`, lazy `OverlayInspectorTab`, lazy `LiveRunnerTab`, lazy `EngineDrilldownModal`, lazy `SnapshotDiffModal`, `BenchmarkPendingCards`, `BenchmarkCharts`, `OverlayInspectorCanvas`.
  - `chat/`: `ChatView` | `history/`: `HistoryView`
  - `settings/`: `SettingsView`, `settingsPluginMetadata.ts`, `tabs/` (`GeneralSettingsTab` incl. JSON Backup & Restore, `SubtitlesSettingsTab`, `TranslationSettingsTab`, `LlmSettingsTab`, `OcrSettingsTab`, `SpeechSettingsTab`, `TtsSettingsTab`, `PluginsSettingsTab`), `MarketplaceView`, `NativePluginsCard`, `DynamicPluginsCard`.
- **Core Modules**: `layoutSolver.ts` (OffscreenCanvas 2D text metrics/inpainting solver), `i18n/` (`en.json`, `pl.json`, `de.json`, `ar.json` merged with `sharedLocales` via `createSharedI18n`), `services/` (`logger.ts`, `smartLineFilter.ts`, `subtitleOperations.ts`, `benchmarkEngine.ts`, `benchmarkScoring.ts`, `benchmarkCatalogData.ts`, `benchmarkMetrics.ts`, `benchmarkEnhancements.ts`, `benchmarkSnapshotDiff.ts`, `benchmarkHistory.ts`, `benchmarkInsights.ts`, `benchmarkAdvanced.ts`, `benchmarkExtendedLabs.ts`, `benchmarkPhase3Labs.ts`, `sceneCanvasRenderer.ts`), `utils/` (`themeEngine.ts`, `settingsBackup.ts`, `soundEffects.ts`, `shortcutHelper.ts`, `clipboard.ts`, `languages.ts`, `engineCategories.ts`, `pluginSchemas.ts`), `hooks/` (`useClipboard.ts`, `usePluginReloader.ts`, `useModelDownloader.ts`).
- **Build Chunking (`vite.config.ts`)**: Uses Rolldown `codeSplitting` groups (`vendor-react`, `vendor-i18n`, `vendor-lucide`, `benchmark-data`) to keep initial and lazy chunks well below 500 kB.

### Rust Backend (`src-tauri/`)
- **Core**: `src/main.rs`, `src/lib.rs` (plugins, `WEBVIEW2_FAST_ARGS`, window builders, IPC registration), `src/clipboard_watcher.rs` (`WM_CLIPBOARDUPDATE`), `src/mcp_bridge.rs` (opt-in localhost `127.0.0.1` Live MCP bridge with Bearer token + SSE `/events`).
- **Audio, Audiobooks & `audio.cpp`**: `src/audiocpp/` (zero-Python `audio.cpp` v0.9.9 runtime, GGUF multi-file SHA-256 catalog in `catalog.json`: `VoxCPM2`, `ZONOS3-Mini`, `KugelAudio`, `MOSS-TTS`, `Drama 3`, `Qwen3-TTS`, `DBS`/`RoFormer`/`DialogueSidon2`, `Overtone`, `WeSpeaker`/`ReDimNet2+`), `src/audio/` (`analysis.rs` FFmpeg + pure-Rust DSP SNR/crest/clipping/HF metrics, `peaks.rs` `.dat`, `parallel_export.rs`), `src/audiobooks/` (EPUB/PDF OCR/DOCX/FB2/MOBI/HTML/RTF/SRT/VTT parsers, micro-fade export, EPUB3 SMIL, Audacity ZIP, long-text auto-split).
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