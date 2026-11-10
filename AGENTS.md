# Project Agent Instructions - Visiglot

## Project Context

This repository is a high-performance desktop application for screen OCR, live translation, and subtitle processing:

- Application: `Visiglot` (`visiglot`)
- Architecture: **Tauri 2** (Rust backend) + **React 19** (TypeScript + Vite 8 + TailwindCSS v4 + Lucide Icons + Oxlint)
- Project root: `.` (workspace root)
- Rust backend root: `src-tauri`

---

## Environment & Commands

### Rust Backend (`src-tauri/`)

- Run fast Rust unit tests (~0.05s, recommended for verification):
  ```powershell
  cargo test --manifest-path src-tauri/Cargo.toml --lib
  ```
- Check Rust backend compilation without full codegen:
  ```powershell
  cargo check --manifest-path src-tauri/Cargo.toml
  ```
- Run Clippy linter for Rust code quality and idioms:
  ```powershell
  cargo clippy --manifest-path src-tauri/Cargo.toml
  ```
- Build backend debug / release binary:
  ```powershell
  cargo build --manifest-path src-tauri/Cargo.toml
  cargo build --manifest-path src-tauri/Cargo.toml --release
  ```

### Frontend (`src/`) & Tauri Desktop App

- Run fast static linting (Oxlint):
  ```powershell
  npm run lint
  ```
- Run TypeScript type checks & production web bundle build (~1.1s):
  ```powershell
  npm run build
  ```
- Start Vite frontend dev server:
  ```powershell
  npm run dev
  ```
- Start full Tauri desktop application in development mode:
  ```powershell
  npm run tauri dev
  ```
  *(Launches Vite dev server and native desktop window with hot module reloading)*
- Build production desktop installers and executables:
  ```powershell
  npm run tauri build
  ```
- Preview built frontend bundle:
  ```powershell
  npm run preview
  ```

### Batch Scripts / Launchers

- **Interactive CLI Dashboard & Dispatcher** (`START_MENU.bat`):
  Console dashboard with ANSI styling, pre-flight environment checks, diagnostics, and quick CLI flags:
  - `START_MENU.bat dev` or `1`: Launches dev environment (`npm run tauri dev`).
  - `START_MENU.bat build` or `3`: Compiles production desktop executable.
  - `START_MENU.bat test` or `t`: Runs test suites (Rust unit tests & frontend verification).
  - `START_MENU.bat diag` or `d`: Hardware and toolchain environment diagnostics.
  - `START_MENU.bat clean` or `repair`: Cleans cache, fixes lockfiles, and resets target states.
- **Fast Desktop Dev Launcher** (`START_DEV_GUI.bat`):
  Direct interactive launcher verifying Node, npm, Git, Rust/Cargo, and MSVC toolchains before starting the Tauri dev server.

---

## Project Layout

### Frontend (`src/`)
- `src/App.tsx`: Main application shell with tab navigation (OCR, Subtitles, Chat, History, Settings).
- `src/main.tsx`: Root application entry point and multi-window router (`RootRouter`) dispatching windows via `?window=` query params.
- `src/api/tauri.ts`: Typed client wrapper consolidating all Tauri `invoke` IPC calls.
- `src/types/index.ts`: TypeScript data models matching Rust backend structs (`AppSettings`, `SubtitleEntry`, `SubtitleProject`, `ChunkTranslationResponse`, etc.).
- `src/layoutSolver.ts`: Canvas2D text metrics layout solver computing font sizes, stretch, and baseline trims for on-screen inpainting overlays.
- `src/components/`:
  - `common/`: Standardized reusable UI primitives:
    - `Modal.tsx`: Accessible dialog wrapper with backdrop and Escape key handling.
    - `SearchableSelect.tsx`: Filterable dropdown with grouped options and category headers.
    - `CollapsibleCard.tsx`: Expandable container card with header actions.
    - `HotkeyRecorder.tsx`: Interactive keyboard shortcut capture component with conflict detection.
    - `GlobalTooltip.tsx` & `HelpTip.tsx`: Consistent contextual tooltips.
    - `LogViewerModal.tsx`: Diagnostic log inspector with level filtering and export.
    - `MultiResultCard.tsx` & `TranslatorInfoCard.tsx`: Multi-engine translation inspection cards.
  - `ocr/`:
    - `OcrView.tsx`: Main OCR control panel (screen capture, clipboard OCR, hotkey status, recognized text editor).
    - `ScreenSelectorModal.tsx`: Interactive full-screen canvas snapshot overlay for drag-and-drop region selection.
    - `GameHudOverlay.tsx`: Floating borderless HUD for in-game / video transparent translation overlays.
    - `QuickTranslatePopup.tsx`: Lightweight fast translation popup.
    - `TextHookerModal.tsx` & `AntiCheatWarningModal.tsx`: Game process memory hooking controls.
  - `subtitles/`:
    - `SubtitleView.tsx`: Core subtitle workspace with table view, line editing, and batch progress tracking.
    - `SubtitleTableView.tsx`: Virtualized/high-performance subtitle rows.
    - `QueuePanel.tsx`: Batch translation queue manager with pause/resume controls.
    - `ManualInputDialog.tsx`: Manual inspection and fallback dialog when LLM responses require human correction.
    - `FindDialog.tsx`: Find & replace dialog for subtitle lines.
    - `ShiftLinesDialog.tsx`: Line timing and translation shift dialog.
    - `DualSubSettingsDialog.tsx`: Configuration for dual-language styling (secondary scale, opacity, positioning).
    - `BulkPasteDialog.tsx`: Rapid multi-line paste and re-alignment tool.
    - `SubtitleProgressDialog.tsx`: Progress tracking dialog for ongoing translation jobs.
    - `VideoExtractDialog.tsx`: Embedded subtitle track extractor from video containers.
  - `chat/`:
    - `ChatView.tsx`: AI assistant chat view for terminology questions, Donghua cultivation terms, and custom translation queries.
  - `history/`:
    - `HistoryView.tsx`: Persistent history log of past OCR captures and translations with search and clipboard copy.
  - `settings/`:
    - `SettingsView.tsx`: Configuration interface for OCR engines, translation APIs, LLM endpoints, hotkeys, and prompt profiles.
    - `ThemePickerDropdown.tsx` & `ColorPresetDropdown.tsx`: Visual theme and palette selectors.
    - `FontPickerDropdown.tsx` & `PixelNumberInput.tsx`: Font family and proportional UI dimension controls.
    - `NativePluginsCard.tsx` & `DynamicPluginsCard.tsx`: Plugin status and reload management cards.
- `src/windows/`:
  - `GameHudWindow.tsx`: Dedicated transparent window host for in-game / video overlay.
  - `QuickPopupWindow.tsx`: Dedicated compact window host for instant cursor translation popup.
- `src/i18n/`: Complete UI localization system:
  - `index.ts`: `react-i18next` initialization, HTML lang/dir attribute updater (`applyHtmlAttributes`).
  - `locales.ts` & `types.ts`: Locale metadata, normalization, and direction indicators.
  - `locales/`: Active locale bundles (`en.json`, `pl.json`, `de.json`, `ar.json`).
- `src/services/`:
  - `logger.ts`: Unified frontend logging singleton with backend log sync and error trapping.
  - `smartLineFilter.ts`: Intelligent filter preventing redundant translation of code, handles, URLs, and target-language prose.
  - `subtitleOperations.ts`: Translation shifting and timeline re-alignment utilities.
- `src/utils/`:
  - `themeEngine.ts`: Theme engine supporting 30+ dark & light presets, custom accent/bg colors, contrast calculation, and DOM variable injection.
  - `soundEffects.ts`: Web Audio API synthesizer for 0-latency shutter, chime, record, and error audio cues.
  - `shortcutHelper.ts`: Tauri shortcut canonicalizer and Polish AltGr diacritic conflict detector.
  - `clipboard.ts`: Safe async clipboard read/write wrappers.
  - `languages.ts`: ISO language code normalizer and supported language registry.
  - `engineCategories.ts`: Engine grouping and classification for dropdown selectors.
- `src/hooks/`:
  - `useClipboard.ts`: React hook for async copying with automatic visual timeout feedback.
  - `usePluginReloader.ts`: Reactive state hook for native and dynamic plugin updates.

### Rust Backend (`src-tauri/`)
- `src-tauri/src/main.rs`: Desktop executable entry point.
- `src-tauri/src/lib.rs`: Tauri builder configuration, plugin registration (`log`, `dialog`, `fs`, `clipboard-manager`, `shell`, `global-shortcut`), `WEBVIEW2_FAST_ARGS`, secondary window builders (`get_or_create_quick_popup`, `get_or_create_game_hud`), and IPC handler declarations.
- `src-tauri/src/clipboard_watcher.rs`: Native Windows clipboard listener (`AddClipboardFormatListener`, `WM_CLIPBOARDUPDATE`) with loop prevention (`set_last_text`).
- `src-tauri/src/config/`:
  - `settings.rs`: Application configuration structures (`AppSettings`, `OcrSettings`, `TranslationSettings`, `SubtitleSettings`, `SpeechSettings`, `TtsSettings`, `UiSettings`), default presets, and thread-safe persistence (`SettingsManager`).
- `src-tauri/src/plugins/`:
  - `manager.rs`: `NativePluginManager` dynamically loading `.dll` plugins using `abi_stable` (`lib_header_from_path`) without main `.exe` recompilation.
  - `auto_build.rs`: `Auto-Build Loader` scanning `plugins_src/` for single `.rs` files or crates and automatically building them to `plugins/*.dll`.
- `ocr_translator_sdk/`:
  - Shared frozen C-ABI definitions: `OcrEngine`, `TranslatorEngine`, `SpeechEngine`, and prefix-type `PluginModule` (`abi_stable`).
- `crates/plugins/`: 13 native `.dll` plugin crates:
  - Translators: `google_free_translator`, `deepl_translator`, `custom_llm_translator`, `grok_translator`.
  - OCR Engines: `windows_ocr`, `tesseract_ocr`, `rapid_ocr`, `baidu_ocr`, `capture2text_ocr`, `google_vision_ocr`.
  - Speech-to-Text: `groq_whisper`, `openai_whisper`, `custom_whisper`.
- `extensions/`: Dynamic QuickJS JavaScript extensions:
  - `extensions/translators/`: 32 web scrapers & dictionary providers editable in plain text.
  - `extensions/ocr/`: `google_vision_free`, `ocr_space`.
- `src-tauri/src/dynamic_extensions/`: QuickJS runtime engine and manifest loader for dynamic JavaScript extensions.
- `src-tauri/src/commands/`: Tauri IPC handler implementations:
  - `ocr_commands.rs`: `start_interactive_snipping`, `capture_full_screen`, `capture_and_ocr`, `ocr_last_saved_area`, `ocr_image_base64`, `ocr_image_multi`.
  - `translate_commands.rs`: `translate_text`, `translate_text_multi`, `get_languages`, `show_game_hud`, `hide_game_hud`.
  - `subtitle_commands.rs`: `load_subtitles`, `check_progress`, `load_progress`, `save_progress`, `export_subtitles`, `translate_subtitle_chunk`, `list_video_subtitle_tracks`, `extract_video_subtitles`.
  - `settings_commands.rs`: `get_settings`, `save_settings`, `get_system_fonts`, `set_window_theme_color`.
  - `speech_commands.rs` & `tts_commands.rs`: Voice dictation and text-to-speech IPC commands.
  - `log_commands.rs`: `log_client_message`, `open_logs_folder`, `get_logs_path`, `get_system_diagnostics`.
  - `plugin_commands.rs`: `get_native_plugins`, `reload_native_plugins`, `get_dynamic_translators`, `reload_dynamic_translators`.
- `src-tauri/src/ocr/`: Modular OCR engine architecture:
  - `mod.rs`: `OcrEngineManager` coordinator supporting concurrent multi-engine recognition.
  - `cleaner.rs`: Text noise stripping, bracket cleaning, and character collapse (`clean_ocr_text`).
  - `layout_engine.rs`: Perimeter background color sampling, barrier detection, line grouping, and inpainting patch generation.
  - `color_analysis.rs`: Dominant and text color extraction.
- `src-tauri/src/translation/`: Modular translation provider architecture:
  - `mod.rs`: `TranslationManager` factory and dispatch.
  - `languages.rs`: ISO 639-1 normalization and language registries.
- `src-tauri/src/subtitles/`: Subtitle processing engine:
  - `ass_parser.rs`: Advanced SubStation Alpha (`.ass` / `.ssa`) parser and emitter preserving styles and formatting tags.
  - `srt_parser.rs`: SubRip (`.srt`) parser and emitter with timestamp formatting.
  - `chunk_manager.rs`: Smart chunking algorithm with token budgeting and context preservation for LLM prompts.
  - `merger.rs`: `DualSubMerger` combining primary and secondary translations into styled bilingual subtitles.
  - `ffmpeg.rs`: FFmpeg subtitle track extractor for video container files (`.mkv`, `.mp4`).
  - `prompts.rs`: Domain-specific prompt templates (General, Anime, Donghua cultivation, Literal).
- `src-tauri/src/screen/`:
  - `capture.rs`: Native Windows GDI screen and bounded region capture into PNG byte arrays (`windows` crate).
  - `snipping.rs`: Interactive snipping tool coordinator.
- `src-tauri/Cargo.toml`: Backend Rust crate dependencies (`tauri 2`, `tokio`, `reqwest`, `windows-rs`, `serde`, `image`).

---

## Core Subsystems & Implementation Guidelines

### 1. IPC & Backend Communication
- **Locations**: `src/api/tauri.ts`, `src/types/index.ts`, `src-tauri/src/commands/`.
- **Rules & Patterns**:
  - **Never invoke raw Tauri IPC strings directly in UI components** (e.g. `invoke('my_command')`). All calls must be registered, typed, and exported in `src/api/tauri.ts`.
  - Share data models strictly via `src/types/index.ts` matching Rust structs with serde annotations.
  - Rust command handlers in `src-tauri/src/commands/` must remain thin adapters: validate arguments, access managed state (`State<'_, Arc<SettingsManager>>`), and delegate heavy operations to dedicated services (`ocr/`, `translation/`, `subtitles/`, `screen/`).
  - Rust commands must return `Result<T, String>` using `.map_err(|e| e.to_string())`.

### 2. UI Design System & Theming
- **Locations**: `src/utils/themeEngine.ts`, `src/index.css`.
- **Rules & Patterns**:
  - The application dynamically supports 30+ Dark and Light theme presets (Visiglot, ChatGPT, OLED, Paper, Nord, Tokyo Night, Dracula, Catppuccin, Solarized, etc.), custom accent/background colors, and user-defined contrast levels (20–100%).
  - **Never hardcode fixed Tailwind background/text color classes** (e.g. `bg-zinc-900`, `text-white`, `border-gray-800`, or arbitrary `#hex` values).
  - Use semantic CSS variables via Tailwind arbitrary values:
    - **Backgrounds**: `bg-[var(--bg)]`, `bg-[var(--panel)]`, `bg-[var(--panel-hover)]`, `bg-[var(--control-bg)]`, `bg-[var(--topbar-bg)]`, `bg-[var(--bg-card)]`
    - **Borders**: `border-[var(--border)]`, `border-[var(--border-strong)]`
    - **Text**: `text-[var(--fg)]`, `text-[var(--fg-dim)]`, `text-[var(--fg-heading)]`
    - **Accents & Highlights**: `bg-[var(--accent)]`, `hover:bg-[var(--accent-hover)]`, `text-[var(--accent)]`
    - **Status indicators**: `var(--c-working)`, `var(--c-processing)`, `var(--c-errored)`, `var(--c-new)`
  - Use `Modal`, `CollapsibleCard`, and `SearchableSelect` from `src/components/common/` rather than creating custom modal containers or dropdowns from scratch.
  - Verify every new component or dialog looks crisp, balanced, and legible in both Dark mode and Light mode presets.

### 3. Internationalization (i18n) & RTL Support
- **Locations**: `src/i18n/`, `src/i18n/locales/*.json` (`en.json`, `pl.json`, `de.json`, `ar.json`).
- **Rules & Patterns**:
  - **Never hardcode user-facing strings** (labels, button texts, modal headers, tooltips, validation messages, error descriptions) directly in JSX.
  - Import and use `useTranslation` from `src/i18n` (`const { t } = useTranslation();`).
  - When introducing new strings, add translation keys to **all 4 supported locale bundles** in `src/i18n/locales/`:
    - `en.json` (English - default)
    - `pl.json` (Polish)
    - `de.json` (German)
    - `ar.json` (Arabic)
  - Account for RTL layout support (Arabic automatically switches `dir="rtl"`). Prefer flexbox, grid, and logical alignment over hardcoded left/right absolute offsets.

### 4. Typography & Dynamic Font Scaling
- **Locations**: `src/index.css`, `src/types/index.ts`.
- **Rules & Patterns**:
  - UI sizing dynamically scales using `--ui-font-scale` defined in `src/index.css` (calculated from `ui_font_size`, default 14px).
  - Prefer proportional pixel scale classes (e.g. `text-[10px]`, `text-[11px]`, `text-[12px]`, `text-[13px]`, `text-[14px]`) which scale proportionally with the user's font size preference.
  - Respect configured font families (`--ui-font-family`, `--code-font-family`). Do not override font families with arbitrary font classes unless strictly required (e.g. code/monospace blocks).
  - Bundled offline font: `Roboto Condensed` (`/fonts/roboto-condensed-latin-ext.woff2`).

### 5. Settings Lifecycle & Persistence
- **Locations**: `src-tauri/src/config/settings.rs`, `src/types/index.ts`, `src/api/tauri.ts`.
- **Rules & Patterns**:
  - **Do NOT store persistent feature configurations in ad-hoc `localStorage` keys.**
  - `AppSettings` is the single source of truth across both Rust and React. It contains sub-configs: `ocr`, `translation`, `llm`, `subtitles`, `speech`, `tts`, `ui`, and `disabled_plugins`.
  - To add a new persistent setting:
    1. Add the field with serde defaults to the corresponding struct in `src-tauri/src/config/settings.rs`.
    2. Add the field to the matching TypeScript interface in `src/types/index.ts`.
    3. Read and write the setting via `api.getSettings()` and `api.saveSettings(newSettings)`.

### 6. Unified Diagnostics & Logging
- **Locations**: `src/services/logger.ts`, `src-tauri/src/commands/log_commands.rs`, `src/components/common/LogViewerModal.tsx`.
- **Rules & Patterns**:
  - Visiglot features a centralized diagnostic logging service. It captures uncaught window errors, unhandled promise rejections, and custom application events.
  - Use `logger` (`import { logger } from '../services/logger';`):
    - `logger.info(source, message, details?)`
    - `logger.warn(source, message, details?)`
    - `logger.error(source, message, details?)`
    - `logger.debug(source, message, details?)`
  - Logs are retained in-memory, cached for crashes, displayed in `LogViewerModal`, and asynchronously synchronized to the Rust backend log file via `api.logClientMessage()`.
  - Avoid raw `console.log` / `console.error` calls for application logic and error reporting.

### 7. Synthesized Sound Effects & Audio Cues
- **Locations**: `src/utils/soundEffects.ts`.
- **Rules & Patterns**:
  - Sound cues are synthesized entirely in real-time via the Web Audio API with zero latency and zero external audio asset dependencies.
  - Use the singleton `soundEffects` (`import { soundEffects } from '../utils/soundEffects';`):
    - `soundEffects.playShutterSound()`: Camera shutter click on screen/region capture.
    - `soundEffects.playSuccessChime()`: Ascending chime on OCR, translation, or transcription completion.
    - `soundEffects.playRecordStart()`: Ascending tone when voice recording begins.
    - `soundEffects.playRecordStop()`: Descending tone when voice recording ends.
    - `soundEffects.playErrorTone()`: Gentle warning tone on failures.
  - Sound effects automatically respect the user's `sound_cues_enabled` toggle in `settings.ui`.

### 8. Keyboard Shortcuts & Global Hotkeys
- **Locations**: `src/utils/shortcutHelper.ts`, `src/components/common/HotkeyRecorder.tsx`, `tauri-plugin-global-shortcut`.
- **Rules & Patterns**:
  - Always normalize shortcuts using `canonicalizeShortcut(rawShortcut)`. Tauri's global shortcut manager strictly requires the modifier order: `Control` -> `Alt` -> `Shift` -> `Super` + Key.
  - **Avoid Polish AltGr diacritic conflicts**: On Windows, AltGr sends `Control + Alt`. Using `Control+Alt+[A|C|E|L|N|O|S|X|Z]` will hijack Polish characters (`ą`, `ć`, `ę`, `ł`, `ń`, `ó`, `ś`, `ź`, `ż`). Always use `getPolishDiacriticConflict(shortcut)` to validate user inputs.
  - Use `HotkeyRecorder` from `src/components/common/HotkeyRecorder.tsx` whenever adding shortcut configuration fields in the UI.

### 9. Clipboard Utilities & System Watcher
- **Locations**: `src/utils/clipboard.ts`, `src/hooks/useClipboard.ts`, `src-tauri/src/clipboard_watcher.rs`.
- **Rules & Patterns**:
  - In React components, use `useClipboard({ timeout?: number })` for visual feedback:
    ```tsx
    const { copy, isCopied } = useClipboard();
    <button onClick={() => copy(text, 'row-1')}>
      {isCopied('row-1') ? <Check /> : <Copy />}
    </button>
    ```
  - For non-hook contexts, use `writeTextToClipboard(text)` and `readTextFromClipboard()` from `src/utils/clipboard.ts`.
  - **Loop Prevention in Native Clipboard Watcher**: The backend `ClipboardWatcher` monitors `WM_CLIPBOARDUPDATE`. When Visiglot copies text programmatically (e.g. auto-copying translated OCR results), **you MUST call `clipboard_watcher.set_last_text(text)`** to prevent the watcher from reacting to its own writes in an infinite loop.

### 10. Multi-Window Routing & Transparent HUD Overlays
- **Locations**: `src/main.tsx`, `src/windows/GameHudWindow.tsx`, `src/windows/QuickPopupWindow.tsx`, `src-tauri/src/lib.rs`.
- **Rules & Patterns**:
  - Visiglot uses secondary webview windows for transparent overlays (`game-hud`) and quick cursor translation popups (`quick-popup`).
  - The frontend entry point `src/main.tsx` inspects `window.location.search` (`?window=game-hud`, `?window=quick-popup`) through `RootRouter` and lazy-loads the corresponding window component.
  - Windows are created with `WEBVIEW2_FAST_ARGS` to bypass proxy resolution and SmartScreen delays for instant startup.
  - When modifying or adding auxiliary windows, ensure transparent background styling (`bg-transparent-hud`), borderless window decorations, and proper DOM cleanup on unmount.

### 11. Subtitle Processing & Smart Line Filtering
- **Locations**: `src/services/smartLineFilter.ts`, `src/services/subtitleOperations.ts`, `src-tauri/src/subtitles/`.
- **Rules & Patterns**:
  - Always check `shouldSkipLineTranslation(rawText, targetLang)` before sending lines to translation APIs or LLMs. It prevents wasted tokens and corrupted translations for code identifiers, repo paths, URLs, pure numbers, and text already in the target language.
  - Subtitle parsers (`ass_parser.rs`, `srt_parser.rs`) must maintain microsecond timestamp precision and preserve ASS style overrides (`{\an8}`, font styling, position tags).
  - When batch translating, maintain numbered markers (`1.`, `2.`, etc.) so chunk responses can be reliably matched back to subtitle indices.
  - Always maintain the `.progress.json` auto-save file format so user translation progress can be recovered after crashes or mid-job pauses.
  - Use `shiftTranslationsByIndices` or `shiftTranslationsRange` from `src/services/subtitleOperations.ts` when implementing line re-alignment or timing shift features.

### 12. OCR Image Preprocessing, Layout & Inpainting
- **Locations**: `src-tauri/src/ocr/layout_engine.rs`, `src-tauri/src/ocr/cleaner.rs`, `src/layoutSolver.ts`.
- **Rules & Patterns**:
  - Clean OCR text noise, repeated character stuttering, and dialog brackets using `clean_ocr_text` (`src-tauri/src/ocr/cleaner.rs`).
  - `layout_engine.rs` performs perimeter background color sampling, barrier detection, and inpainting patch generation (`finalize_layout_and_inpainting`).
  - `src/layoutSolver.ts` uses OffscreenCanvas 2D metrics to calculate target font size, horizontal stretch (`fontStretchPct`), and baseline trim offsets (`getTopTrimOffsetPx`) to replace on-screen text precisely without overflowing the original bounding box.

### 13. Languages & Dynamic/Native Plugins
- **Locations**: `src/utils/languages.ts`, `src/utils/engineCategories.ts`, `ocr_translator_sdk/`, `crates/plugins/`, `extensions/`.
- **Rules & Patterns**:
  - Always normalize language identifiers using `normalizeLanguageCode(code)` from `src/utils/languages.ts`. It maps arbitrary user/engine strings (`"Polish"`, `"pl-PL"`, `"polski"`, `"POL"`) to canonical ISO codes (`pl`).
  - Native plugins (`crates/plugins/`) use frozen C-ABI definitions (`ocr_translator_sdk`) and are built into `.dll` files via `abi_stable`.
  - Dynamic extensions (`extensions/`) are plain-text JavaScript files running in embedded QuickJS (`src-tauri/src/dynamic_extensions/`).
  - Use `buildTranslationSelectGroups` from `src/utils/engineCategories.ts` to group native plugins, dynamic scrapers, and API engines in UI dropdowns.

---

## Common Pitfalls & Anti-Patterns to Avoid

1. **Hardcoding Colors or Hex Values in UI**:
   - *Wrong*: `<div className="bg-zinc-900 text-white border-gray-700">`
   - *Right*: `<div className="bg-[var(--panel)] text-[var(--fg)] border-[var(--border)]">`
   - *Why*: Hardcoded colors break in Light mode and in all 30+ custom theme presets.

2. **Hardcoding Text Directly in JSX**:
   - *Wrong*: `<button>Save Changes</button>`
   - *Right*: `<button>{t('settings.save')}</button>`
   - *Why*: Bypasses the i18n system, breaks German, Polish, and Arabic translations, and breaks RTL layout.

3. **Storing Feature State in Ad-Hoc `localStorage`**:
   - *Wrong*: `localStorage.setItem('my_feature_flag', 'true')`
   - *Right*: Add field to `AppSettings` in `settings.rs` and `src/types/index.ts`, persist with `api.saveSettings()`.
   - *Why*: Causes state fragmentation, cannot be read by Rust background threads, and is lost on cache clears.

4. **Bypassing `src/api/tauri.ts` with Direct `invoke()`**:
   - *Wrong*: `invoke('my_command', { arg })` inside a React component.
   - *Right*: Add `myCommand` wrapper to `src/api/tauri.ts` with shared types from `src/types/index.ts`.
   - *Why*: Eliminates type safety and duplicates IPC call logic across components.

5. **Triggering Infinite Clipboard Loops**:
   - *Wrong*: Writing to clipboard in Rust/JS without updating `set_last_text`.
   - *Right*: Call `clipboard_watcher.set_last_text(text)` whenever Visiglot copies text.
   - *Why*: The system clipboard listener detects the change, triggers auto-translation, and re-copies in an endless loop.

6. **Windows GDI Resource Leaks**:
   - *Wrong*: Calling `CreateCompatibleDC` or `CreateCompatibleBitmap` in `screen/capture.rs` without cleanup.
   - *Right*: Every acquired handle must be released with `ReleaseDC`, `DeleteDC`, or `DeleteObject`.
   - *Why*: GDI resource exhaustion causes desktop artifacts, application freezing, and Windows handle exhaustion.

7. **Hijacking Polish AltGr Keys with Global Shortcuts**:
   - *Wrong*: Assigning shortcuts like `Ctrl+Alt+S` or `Ctrl+Alt+A`.
   - *Right*: Check with `getPolishDiacriticConflict(shortcut)` and canonicalize modifier order with `canonicalizeShortcut`.
   - *Why*: On Windows, AltGr generates `Ctrl+Alt`. Hijacking `Ctrl+Alt+S` prevents users from typing `ś`.

8. **Breaking Subtitle Timestamps or Numbered Markers**:
   - *Wrong*: Stripping index markers (`1.`, `2.`) in LLM prompts or output parsing.
   - *Right*: Preserve exact ordering and timestamp formats (`00:00:00,000` for SRT, `0:00:00.00` for ASS).
   - *Why*: Causes subtitle desynchronization and corrupts exported video subtitles.

---

## Pre-Implementation & System Impact Assessment

Before implementing any new feature, dialog, or backend command, review this 8-point impact checklist:

1. **Theming & Color Tokens**: Does the new UI use semantic CSS variables (`var(--bg)`, `var(--panel)`, `var(--border)`, `var(--fg)`, `var(--accent)`)? Does it render legibly in both Dark and Light theme presets?
2. **Internationalization (i18n)**: Are all visible strings wrapped in `useTranslation()` (`t(...)`)? Are keys added to all 4 locale bundles (`en.json`, `pl.json`, `de.json`, `ar.json`)? Does the layout hold up in RTL (Arabic)?
3. **Settings Synchronization**: If the feature introduces user options, are they defined in `AppSettings` (both in Rust `src-tauri/src/config/settings.rs` and TypeScript `src/types/index.ts`) and persisted via `api.saveSettings()`?
4. **Logging & Diagnostics**: Are errors and critical diagnostics logged using `logger.info` / `logger.error` (`src/services/logger.ts`) rather than orphaned `console.log` statements?
5. **Shortcuts & Hotkeys**: If shortcuts are introduced, are they canonicalized (`canonicalizeShortcut`) and checked against Polish AltGr diacritic collisions (`getPolishDiacriticConflict`)?
6. **Clipboard Interactions**: If clipboard text is read or written, does it use `useClipboard` / `clipboard.ts`, and does it notify `clipboard_watcher.set_last_text` to prevent infinite loops?
7. **Audio Feedback**: If audio feedback is appropriate for the action, is `soundEffects` called, and does it respect `settings.ui.sound_cues_enabled`?
8. **Verification**: Do both verification commands pass cleanly without errors?
   - `npm run lint` & `npm run build` (~1.5s)
   - `cargo test --manifest-path src-tauri/Cargo.toml --lib` & `cargo check --manifest-path src-tauri/Cargo.toml` (~0.05s)

---

## Verification Expectations

### Static Analysis & Frontend Build
After any UI component, hook, or frontend script change, run:
```powershell
npm run lint
npm run build
```
Both commands together take ~1.5 seconds and guarantee TypeScript types compile and Vite bundles cleanly.

### Rust Backend Tests & Type Checks
After any backend Rust logic modification (`src-tauri/src/`), run unit tests and compilation check:
```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo check --manifest-path src-tauri/Cargo.toml
```
*(Unit tests cover ASS/SRT parsers, chunk manager token budgeting, and dual-sub merger in ~0.05s).*

For code cleanliness and idiom verification:
```powershell
cargo clippy --manifest-path src-tauri/Cargo.toml
```

### Full Desktop Application Verification
To verify IPC commands and frontend integration together:
```powershell
npm run tauri dev
```

---

## Git Commit Policy

- Make incremental git commits after each working milestone, new feature, bug fix, or test suite addition.
- Follow Conventional Commits format:
  - `feat: ...` for new features or capabilities
  - `fix: ...` for bug fixes
  - `refactor: ...` for code refactoring without behavior change
  - `test: ...` for adding or updating tests
  - `docs: ...` for documentation updates
- Keep commits focused and atomic so any potential regressions can easily be tracked or reverted.
- **Always verify tests and build pass** (`npm run build` and `cargo test --manifest-path src-tauri/Cargo.toml --lib`) before committing changes.
