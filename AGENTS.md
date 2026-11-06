# Project Agent Instructions - OCR & Subtitle Translator

## Project Context

This repository is a high-performance desktop application for screen OCR, live translation, and subtitle processing:

- Application: `OCR & Subtitle Translator` (`ocr-subtitle-translator`)
- Architecture: **Tauri 2** (Rust backend) + **React 19** (TypeScript + Vite 8 + TailwindCSS v4 + Lucide Icons + Oxlint)
- Project root: `d:\Programowanie\Projekty\Rust\ocrTranslator-Rust`
- Rust backend root: `d:\Programowanie\Projekty\Rust\ocrTranslator-Rust\src-tauri`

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
- `src/api/tauri.ts`: Typed client wrapper for Tauri `invoke` IPC calls.
- `src/types/index.ts`: TypeScript data models matching Rust backend structs (`AppSettings`, `SubtitleEntry`, `SubtitleProject`, `ChunkTranslationResponse`, etc.).
- `src/components/`:
  - `ocr/`:
    - `OcrView.tsx`: Main OCR control panel (screen capture, clipboard OCR, hotkey status, recognized text editor).
    - `ScreenSelectorModal.tsx`: Interactive full-screen canvas snapshot overlay for drag-and-drop region selection.
    - `GameHudOverlay.tsx`: Floating borderless HUD for in-game / video transparent translation overlays.
  - `subtitles/`:
    - `SubtitleView.tsx`: Core subtitle workspace with table view, line editing, and batch progress tracking.
    - `QueuePanel.tsx`: Batch translation queue manager with pause/resume controls.
    - `ManualInputDialog.tsx`: Manual inspection and fallback dialog when LLM responses require human correction.
    - `FindDialog.tsx`: Find & replace dialog for subtitle lines.
    - `DualSubSettingsDialog.tsx`: Configuration for dual-language styling (secondary scale, opacity, positioning).
    - `BulkPasteDialog.tsx`: Rapid multi-line paste and re-alignment tool.
    - `SubtitleProgressDialog.tsx`: Progress tracking dialog for ongoing translation jobs.
  - `chat/`:
    - `ChatView.tsx`: AI assistant chat view for terminology questions, Donghua cultivation terms, and custom translation queries.
  - `history/`:
    - `HistoryView.tsx`: Persistent history log of past OCR captures and translations with search and clipboard copy.
  - `settings/`:
    - `SettingsView.tsx`: Configuration interface for OCR engines, translation APIs, LLM endpoints, hotkeys, and prompt profiles.

### Rust Backend (`src-tauri/`)
- `src-tauri/src/main.rs`: Desktop executable entry point.
- `src-tauri/src/lib.rs`: Tauri builder configuration, plugin registration (`log`, `dialog`, `fs`, `clipboard-manager`, `shell`, `global-shortcut`), state initialization (`SettingsManager`), and IPC handler declarations.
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
  - `extensions/translators/`: 32 web scrapers & dictionary providers (Bing, Yandex, Reverso, Papago, Baidu, Youdao, Transmart, Alibaba, Cambridge, Linguee, Pons, ModernMT, MyMemory, LibreTranslate, etc.) editable in plain text.
  - `extensions/ocr/`: `google_vision_free`, `ocr_space`.
- `src-tauri/src/commands/`: Tauri IPC handler implementations:
  - `ocr_commands.rs`: `capture_full_screen`, `capture_and_ocr`, `ocr_last_saved_area`, `ocr_image_base64`.
  - `translate_commands.rs`: `translate_text`, `get_languages`.
  - `subtitle_commands.rs`: `load_subtitles`, `check_progress`, `load_progress`, `save_progress`, `export_subtitles`, `translate_subtitle_chunk`.
  - `settings_commands.rs`: `get_settings`, `save_settings`.
  - `plugin_commands.rs`: `get_loaded_plugins`, `reload_plugins`.
- `src-tauri/src/config/`:
  - `settings.rs`: Application configuration structures (`AppSettings`, `OcrSettings`, `TranslationSettings`, `SubtitleSettings`), default presets, and thread-safe file persistence (`SettingsManager`).
- `src-tauri/src/ocr/`: Modular OCR provider architecture (`OcrProvider` async trait):
  - `windows_ocr.rs`: Native Windows Media OCR engine (`windows` crate).
  - `google_vision.rs`: Google Cloud Vision API and free endpoints.
  - `tesseract.rs`: Local Tesseract CLI runner.
  - `rapid_ocr.rs`: RapidOCR local engine.
  - `baidu.rs`: Baidu AIP OCR.
  - `capture2text.rs`: Capture2Text CLI runner.
  - `mod.rs`: `OcrEngineManager` coordinator supporting concurrent multi-engine recognition.
- `src-tauri/src/translation/`: Modular translation provider architecture (`TranslationProvider` async trait):
  - `google_free.rs`: Free Google Translate API client.
  - `deepl.rs`: DeepL REST API client.
  - `custom_llm.rs`: OpenAI-compatible LLM client (ChatGPT, OpenRouter, local Ollama/LM Studio).
  - `grok.rs`: Grok translator integration.
  - `multi.rs`: Fallback and aggregator providers (MyMemory, Bing).
  - `languages.rs`: Language code normalization and list of supported languages.
  - `mod.rs`: `TranslationManager` factory and dispatch.
- `src-tauri/src/subtitles/`: Subtitle processing engine:
  - `ass_parser.rs`: Advanced SubStation Alpha (`.ass` / `.ssa`) parser and emitter preserving styles and formatting tags.
  - `srt_parser.rs`: SubRip (`.srt`) parser and emitter with timestamp formatting.
  - `chunk_manager.rs`: Smart chunking algorithm with token budgeting and context preservation for LLM prompts.
  - `merger.rs`: `DualSubMerger` combining primary and secondary translations into styled bilingual subtitles.
  - `ffmpeg.rs`: FFmpeg subtitle track extractor for video container files (`.mkv`, `.mp4`).
  - `prompts.rs`: Domain-specific prompt templates (General, Anime, Donghua cultivation, Literal).
- `src-tauri/src/screen/`:
  - `capture.rs`: Native Windows GDI screen and bounded region capture into PNG byte arrays (`windows` crate).
- `src-tauri/Cargo.toml`: Backend Rust crate dependencies (`tauri 2`, `tokio`, `reqwest`, `windows-rs`, `serde`, `image`).

---

## Coding Guidance

- **Rust Tauri Commands**:
  - Keep command functions in `src-tauri/src/commands/` lightweight. Validate parameters, access managed state (`State<'_, Arc<SettingsManager>>`), and delegate heavy logic to core service modules (`ocr/`, `translation/`, `subtitles/`, `screen/`).
  - Return `Result<T, String>` across all IPC commands, converting errors using `.map_err(|e| e.to_string())`.
  - Keep async functions non-blocking with `tokio` and `reqwest` async streams.
- **Windows GDI Resource Management**:
  - In `src-tauri/src/screen/capture.rs`, always properly release and delete GDI resources (`ReleaseDC`, `DeleteDC`, `DeleteObject`). Unreleased GDI handles cause memory and handle leaks on Windows.
- **Subtitle Processing Integrity**:
  - Always maintain timestamp precision and ordering when parsing and exporting subtitles (`00:00:00,000` for SRT, `0:00:00.00` for ASS).
  - When updating chunking logic or LLM prompts, ensure numbering markers (`1.`, `2.`, etc.) remain consistent so translations can be accurately matched back to original subtitle indices.
  - Always support the `.progress.json` auto-save file format so user work can be recovered if the application closes or errors occur mid-batch.
- **Frontend Practices (React 19 & TypeScript)**:
  - Consolidate all Tauri IPC invocations in `src/api/tauri.ts` rather than invoking commands ad-hoc in UI components.
  - Keep TypeScript strict with shared types from `src/types/index.ts`.
  - Run `npm run lint` and `npm run build` to catch unhandled hook dependencies, state cascading renders, or type discrepancies.
- **Scope & Style**:
  - Keep code changes focused and scoped strictly to the requested feature or fix.
  - Write clean comments and descriptive symbol names.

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
