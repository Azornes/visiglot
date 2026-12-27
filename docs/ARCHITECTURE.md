# Visiglot Architecture

High-level reference for how the Tauri 2 desktop backend, React 19 frontend, shared UI submodule, IPC contract, and media/plugin runtimes fit together.

## Overview

```mermaid
flowchart TD
    Boot["index.html + public/boot.js (strict CSP)"] --> Main["src/main.tsx (RootRouter)"]
    Main --> App["App.tsx (Main Window)"]
    Main --> Hud["GameHudWindow (?window=game-hud)"]
    Main --> Popup["QuickPopupWindow (?window=quick-popup)"]
    Main --> Dict["DictationOverlayWindow (?window=dictation-overlay)"]
    App --> SharedUI["src/shared-ui (Reusable UI Submodule)"]
    App --> Ipc["src/api/tauri.ts + generated/ipcCommands.ts"]
    Ipc -.-> Poly["src/api/tauriBrowserPolyfill.ts (Browser/E2E Shim)"]
    Ipc --> Cmds["src-tauri/src/commands/ (Thin IPC Adapters)"]
    Cmds --> Settings["SettingsManager (AppSettings)"]
    Cmds --> Engines["OCR / Translation / Subtitles / Audiobooks"]
    Cmds --> AudioCpp["src-tauri/src/audiocpp/ + audio/"]
    Cmds --> Plugins["src-tauri/src/plugins/ (abi_stable DLLs)"]
    Cmds --> QuickJS["src-tauri/src/dynamic_extensions/ (rquickjs)"]
    Catalog["catalog.json (Shared Model Catalog)"] --> App
    Catalog --> AudioCpp
```

## Frontend (`src/`) & `src/shared-ui`

- **Stack**: React 19, TypeScript, Vite 8, TailwindCSS v4, `i18next` (`en`, `pl`, `de`, `ar` RTL), Lucide icons, and Oxlint (`--deny-warnings`).
- **Entry & Routing (`src/main.tsx`)**: `RootRouter` reads `?window=` to mount either the primary `App.tsx` shell or one of the 3 borderless overlay windows.
- **Primary Tabs (`src/App.tsx`)**: OCR Translator, Subtitles & Dubbing Studio, Audiobooks, AI Assistant Chat, History, Benchmarks, and Settings.
- **Shared UI Submodule (`src/shared-ui/`)**: Reusable presentational primitives (`AppShell`, `SettingsLayout`, `HotkeyRecorder`, `HotkeysSettingsSection`, `Modal`, `Switch`, `SearchableSelect`, theme engine, and shared locales). Read `src/shared-ui/AGENT_RULES.md` before changing anything in the submodule.

## Multi-Window Model

| Window Label | Route / Query | Builder | Purpose |
| --- | --- | --- | --- |
| `main` | `index.html` | `src-tauri/tauri.conf.json` | Main desktop workspace (1280×840, min 960×640, frameless) |
| `quick-popup` | `index.html?window=quick-popup` | `get_or_create_quick_popup` in `src-tauri/src/lib.rs` | Transparent always-on-top selection translation popup |
| `game-hud` | `index.html?window=game-hud` | `get_or_create_game_hud` in `src-tauri/src/lib.rs` | Transparent always-on-top live OCR overlay |
| `dictation-overlay` | `index.html?window=dictation-overlay` | `src-tauri/src/lib.rs` | Minimal voice dictation state indicator |

All secondary WebView2 windows inherit `WEBVIEW2_FAST_ARGS`. `merge_webview2_browser_args` preserves pre-existing `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` (such as `--remote-debugging-port` for desktop CDP E2E tests).

## IPC Contract

- **Single Typed Surface**: UI components never call raw `invoke()`. All calls go through `src/api/tauri.ts`, which delegates to `invokeTyped` in `src/api/generated/ipcCommands.ts`.
- **Parity Generator**: `scripts/generate-ipc-types.mjs` parses Rust command signatures under `src-tauri/src/commands/` (including split directories such as `audio_commands/`, `model_commands/`, and `plugin_commands/`) and registration in `src-tauri/src/lib.rs`.
  - Regenerate after changing Tauri commands: `npm run generate:ipc`
  - Verify parity in CI/locally: `npm run test:ipc`
- **Browser Preview / E2E Shim**: `src/api/tauriBrowserPolyfill.ts` provides mock responses outside Tauri so Chromium E2E specs (`scripts/e2e/specs/`) and live previews run deterministically.
- **Thin Command Adapters**: Handlers under `src-tauri/src/commands/` validate arguments, read `State<'_, Arc<SettingsManager>>`, delegate work to domain modules, and return `Result<T, String>`.

## Configuration (`AppSettings`)

`AppSettings` (`src-tauri/src/config/settings/mod.rs`) is the single source of truth persisted by `SettingsManager` and mirrored in `src/types/index.ts`:

- Feature sections: `ocr`, `translation`, `llm`, `subtitles`, `speech`, `tts`, `ui`
- Shared paths & plugins: `global_models_dir`, `extra_models_dirs`, `huggingface_cache_dir`, `disabled_plugins`, `plugin_configs`

Read and update settings via `src/api/tauri.ts` rather than ad-hoc `localStorage`.

## Security & Local Integrations

- **Strict CSP**: `src-tauri/tauri.conf.json` enforces `script-src 'self'` with no inline scripts (`object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`). Startup boot code lives in `public/boot.js`.
- **Live MCP & Standalone MCP**: Optional loopback-only bridge (`src-tauri/src/mcp_bridge.rs`) and zero-dependency stdio project server documented in [MCP_SERVER.md](MCP_SERVER.md).
- **Clipboard & Hotkeys**: `src-tauri/src/clipboard_watcher.rs` prevents self-triggered translation loops via `set_last_text`. `src/shared-ui/utils/shortcutHelper.ts` canonicalizes shortcuts and guards against Polish AltGr collisions (`Control+Alt+[A|C|E|L|N|O|S|X|Z]`).

## Related Documentation

- [Plugin Development (`ocr_translator_sdk`)](PLUGIN_DEVELOPMENT.md)
- [QuickJS Extensions (`extensions/`)](QUICKJS_EXTENSIONS.md)
- [`audio.cpp` & Audio Pipeline](AUDIOCPP_PIPELINE.md)
- [MCP Server (`scripts/visiglot-mcp.mjs`)](MCP_SERVER.md)
- [Contributing & Verification](../CONTRIBUTING.md)
