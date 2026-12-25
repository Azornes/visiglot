# Visiglot

[![CI](https://github.com/Azornes/visiglot/actions/workflows/ci.yml/badge.svg)](https://github.com/Azornes/visiglot/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Desktop application for screen OCR, live translation, subtitle and dubbing workflows, and multi-voice audiobook production. Built with **Tauri 2 (Rust)** and **React 19 (TypeScript, Vite 8, TailwindCSS v4)**.

## Features

- **Screen OCR & Live Translation**: Region/window capture, game HUD overlay, quick-translate popup, clipboard watcher (`WM_CLIPBOARDUPDATE`), and text-hooker integration. Supports Windows OCR, OneOCR, Tesseract, RapidOCR, PP-OCRv6, Baidu AIP, Google Cloud Vision, Capture2Text, Mirage, and QuickJS OCR plugins.
- **Translation & AI Assistant**: Google Free, DeepL, Grok/Grok Web, Opus-MT, and OpenAI-compatible LLM endpoints (OpenAI, Claude, Ollama, LM Studio, Groq, llama-swap), with translation memory, glossaries, TMX import/export, and an in-app terminology chat assistant.
- **Subtitle & Dubbing Studio**: Virtualized editor for `.ass`, `.ssa`, and `.srt` files, token-budgeted LLM chunking, dual-subtitle merging, video subtitle extraction, waveform timeline, M&E stem separation (`DBS` / `RoFormer` / `DialogueSidon2`), quality review, and FFmpeg video muxing.
- **Multi-Voice Audiobooks & Local Audio (`audio.cpp`)**: Import EPUB, PDF (with OCR fallback), DOCX, FB2, MOBI, HTML, RTF, SRT, and VTT. Character casting, pronunciation lexicon (PLS/JSON), DSP QA checks, and export to M4B, EPUB3 read-along SMIL, Audacity ZIP, or video book MP4. Optional local GGUF inference via `audio.cpp` (VoxCPM2, ZONOS3-Mini, KugelAudio, MOSS-TTS, Drama 3, Qwen3-TTS, Overtone, WeSpeaker/ReDimNet2+).
- **Speech Recognition (STT)**: Groq Whisper, OpenAI Whisper, custom Whisper endpoints, Chrome Speech, Whistle STT, and local VAD/recording history with FTS5 search.
- **Benchmarks & Inspector**: Empirical OCR/translator leaderboards, snapshot diffs, Markdown reports, latency/cost insights, and an overlay rendering inspector.
- **Extensibility**: 27 native C-ABI plugin crates (`crates/plugins/`, `abi_stable` + `ocr_translator_sdk`) plus sandboxed QuickJS JavaScript extensions (`extensions/`) loaded without recompiling.
- **Localization & Theming**: 4 UI languages (`en`, `pl`, `de`, with full RTL `ar` support) and 30+ dark/light theme presets with adjustable contrast and font scaling.
- **MCP Integration**: Standalone stdio MCP server (`scripts/visiglot-mcp.mjs`) and optional localhost-only live MCP bridge for external AI clients. See [docs/MCP_SERVER.md](docs/MCP_SERVER.md).

## Prerequisites

- **Windows** (primary desktop target; uses Win32 GDI, DirectWrite, WebView2, and Windows Media OCR APIs)
- **Node.js 22+** and `npm`
- **Rust stable toolchain** (1.90+, edition 2024)
- **Visual Studio C++ Build Tools (MSVC)** with the Windows SDK
- **Optional runtime tools**:
  - `ffmpeg` / `ffprobe` on `PATH` for video extraction, dubbing audio analysis, mastering, and export
  - `audio.cpp` binary + GGUF models (configurable in-app under Model Center) for offline TTS/separation/ASR

## Quick Start

Clone with submodules:

```bash
git clone --recurse-submodules https://github.com/Azornes/visiglot.git
cd visiglot
npm install
```

Start in development mode:

```powershell
# Interactive launcher (Windows)
.\START_MENU.bat

# Fast dev GUI launcher
.\START_DEV_GUI.bat

# Or directly via npm
npm run tauri dev
```

## Build and Verification

```bash
# Frontend: shared-ui checks, 4-locale i18n parity, IPC parity, unit tests, lint, type-check & build
npm test && npm run lint && npm run build

# Rust backend
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --no-deps -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib

# Production desktop installer
npm run tauri build
```

Optional Playwright E2E smoke test against a running dev server (`E2E_BASE_URL`, default `http://localhost:3000`):

```bash
npm run test:e2e
```

## Project Layout

- `src/` — React 19 frontend (OCR, Subtitles/Dubbing, Audiobooks, Chat, History, Benchmarks, Settings)
- `src/shared-ui/` — Reusable presentational UI submodule ([`Azornes/shared-ui`](https://github.com/Azornes/shared-ui))
- `src-tauri/` — Tauri 2 Rust backend, audio/DSP pipeline, `audio.cpp` integration, QuickJS host, and IPC commands
- `ocr_translator_sdk/` — Shared C-ABI plugin SDK crate (`abi_stable`)
- `crates/plugins/` — 27 native Rust plugin crates
- `extensions/` — QuickJS JavaScript OCR and translator extensions
- `scripts/` — i18n/IPC generators, MCP server, and verification scripts
- `docs/` — Additional guides ([MCP server](docs/MCP_SERVER.md))

## Contributing & Security

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Azornes.
