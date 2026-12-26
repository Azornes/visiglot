<h1 align="center">Visiglot</h1>

<p align="center"><i>Windows desktop app for screen OCR, live translation, subtitles and dubbing, and multi-voice audiobooks. Built with <strong>Tauri 2 (Rust)</strong> and <strong>React 19 (TypeScript)</strong>.</i></p>

<p align="center">
  <a href="https://github.com/Azornes/visiglot/releases"><img alt="Visiglot" src="https://img.shields.io/badge/Visiglot-1a1a1a?style=for-the-badge&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj4KICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtOS41MjQgLTExLjkwNSkgc2NhbGUoMS4xOTA0NzYpIj4KICAgIDxwYXRoIGZpbGw9IiNEOTc3M0EiIGQ9Ik04IDUxYzItMTMgNy0yMCAxNS0yNGwtMi02Yy0xLTQgMS03IDYtOXMxMC0yIDEyIDJsMyA4aDE2bDMtOGMyLTQgNy00IDEyLTJzNyA1IDYgOWwtMiA2YzggNCAxMyAxMSAxNSAyNEw4MCA1N0gyMCIvPgogICAgPHBhdGggZmlsbD0iIzdENDAyNiIgZD0iTTggNTFsMTIgNiA2MCAwIDEyLTZjMiAxNi0yIDMxLTIyIDMzLTEzIDItMjcgMi00MC0xbC0xNCA4Yy0zIDItNCAwLTMtNGwzLTExYy04LTYtOS0xNS04LTI1Ii8%2BCiAgICA8cmVjdCB3aWR0aD0iNjMiIGhlaWdodD0iNDAiIHg9IjE4LjUiIHk9IjM0IiBmaWxsPSIjRThFNURGIiByeD0iMjAiLz4KICAgIDxwYXRoIGZpbGw9IiMyNTI1MjQiIGQ9Ik0zNyA0Mi41YTcuMyAxMS40IDYgMTAwIDIzIDcuMyAxMS40IDYgMTAwLTIzbTIgNGEyLjUgMy40IDE0IDExLS4xIDBNNjMgNDIuNWE3LjMgMTEuNCA2IDEwMCAyMyA3LjMgMTEuNCA2IDEwMC0yM20xLjYgNGEyLjUgMy40IDE0IDExLS4xIDAiLz4KICA8L2c%2BCjwvc3ZnPgo%3D"><img alt="Version v3.1.1" src="https://img.shields.io/badge/v3.1.1-0D2A4A?style=for-the-badge"></a>
  <a href="https://github.com/Azornes/visiglot"><img alt="GitHub Clones" src="https://img.shields.io/badge/dynamic/json?color=2F80ED&amp;label=Clone&amp;query=count&amp;url=https://gist.githubusercontent.com/Azornes/1b92dd5ed9243578c286dcd89058ef30/raw/clone.json&amp;logo=github&amp;style=for-the-badge&amp;labelColor=1a1a1a"></a>
  <a href="https://visitorbadge.io/status?path=https%3A%2F%2Fgithub.com%2FAzornes%2Fvisiglot"><img alt="Visitors" src="https://api.visitorbadge.io/api/combined?path=https%3A%2F%2Fgithub.com%2FAzornes%2Fvisiglot&amp;countColor=%2303ae5f&amp;style=for-the-badge&amp;labelStyle=none&amp;labelColor=1a1a1a"></a>
  <img alt="Rust 1.97+" src="https://img.shields.io/badge/Rust-1.97+-2564ae?style=for-the-badge&amp;logo=rust&amp;logoColor=white&amp;labelColor=1a1a1a">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-1a1a1a?style=for-the-badge&amp;logo=typescript&amp;logoColor=3178C6&amp;labelColor=1a1a1a">
  <br>
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-0D2A4A?style=for-the-badge&amp;logo=tauri&amp;logoColor=24C8D8&amp;labelColor=1a1a1a">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-2564ae?style=for-the-badge&amp;logo=react&amp;logoColor=61DAFB&amp;labelColor=1a1a1a">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-0D2A4A?style=for-the-badge&amp;labelColor=1a1a1a"></a>
  <br>
  <a href="https://github.com/Azornes/visiglot/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Azornes/visiglot/ci.yml?branch=master&amp;label=CI&amp;style=for-the-badge&amp;labelColor=1a1a1a"></a>
  <a href="https://github.com/Azornes/visiglot/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://img.shields.io/github/actions/workflow/status/Azornes/visiglot/codeql.yml?branch=master&amp;label=CodeQL&amp;style=for-the-badge&amp;labelColor=1a1a1a"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/Azornes/visiglot"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/Azornes/visiglot/badge?style=for-the-badge"></a>
  <br>
  <a href="https://github.com/sponsors/Azornes"><img alt="Sponsor" src="https://img.shields.io/badge/Sponsor-EA4AAA?style=for-the-badge&amp;logo=githubsponsors&amp;logoColor=magenta&amp;labelColor=1a1a1a"><img alt="GitHub" src="https://img.shields.io/badge/--1a1a1a?style=for-the-badge&amp;logo=github&amp;logoColor=white"></a>
  <a href="https://ko-fi.com/azornes"><img alt="Ko-fi" src="https://img.shields.io/badge/Ko--fi-F16061?style=for-the-badge&amp;logo=ko-fi&amp;logoColor=white"></a>
</p>

<p align="center">
  <strong>🔹 <a href="#quick-start">Quick Start</a></strong>
  &nbsp; | &nbsp;
  <strong>⚙️ <a href="#build-and-verification">Build &amp; Verification</a></strong>
  &nbsp; | &nbsp;
  <strong>🔌 <a href="docs/MCP_SERVER.md">MCP Server</a></strong>
  &nbsp; | &nbsp;
  <strong>🤝 <a href="CONTRIBUTING.md">Contributing</a></strong>
</p>

---

## Features

- **Screen OCR & Live Translation**: Region/window capture, game HUD overlay, quick-translate popup, clipboard watcher (`WM_CLIPBOARDUPDATE`), and text-hooker integration. Supports Windows OCR, OneOCR, Tesseract, RapidOCR, PP-OCRv6, Baidu AIP, Google Cloud Vision, Capture2Text, Mirage, and QuickJS OCR plugins.
- **Translation & AI Assistant**: Google Free, DeepL, Grok/Grok Web, Opus-MT, and OpenAI-compatible LLM endpoints (OpenAI, Claude, Ollama, LM Studio, Groq, llama-swap), with translation memory, glossaries, TMX import/export, and an in-app terminology chat assistant.
- **Subtitle & Dubbing Studio**: Virtualized editor for `.ass`, `.ssa`, and `.srt` files, token-budgeted LLM chunking, dual-subtitle merging, video subtitle extraction, waveform timeline, M&E stem separation (`DBS` / `RoFormer` / `DialogueSidon2`), quality review, and FFmpeg video muxing.
- **Multi-Voice Audiobooks & Local Audio (`audio.cpp`)**: Import EPUB, PDF (with OCR fallback), DOCX, FB2, MOBI, HTML, RTF, SRT, and VTT. Character casting, pronunciation lexicon (PLS/JSON), DSP QA checks, and export to M4B, EPUB3 read-along SMIL, Audacity ZIP, or video book MP4. Optional local GGUF inference via `audio.cpp` (VoxCPM2, ZONOS3-Mini, KugelAudio, MOSS-TTS, Drama 3, Qwen3-TTS, Overtone, WeSpeaker/ReDimNet2+).
- **Speech Recognition (STT)**: Groq Whisper, OpenAI Whisper, custom Whisper endpoints, Chrome Speech, Whistle STT, and local VAD/recording history with FTS5 search.
- **Benchmarks & Inspector**: OCR and translator benchmarks, snapshot diffs, Markdown reports, latency and cost breakdowns, and an overlay rendering inspector.
- **Extensibility**: 27 native C-ABI plugin crates (`crates/plugins/`, `abi_stable` + `ocr_translator_sdk`) and sandboxed QuickJS JavaScript extensions (`extensions/`). Both load dynamically; JS extensions need no compilation.
- **Localization & Theming**: 4 UI languages (`en`, `pl`, `de`, and RTL `ar`) and 30 dark/light theme presets with adjustable contrast and font scaling.
- **MCP Integration**: Standalone stdio MCP server (`scripts/visiglot-mcp.mjs`) and optional localhost-only live MCP bridge for external AI clients. See [docs/MCP_SERVER.md](docs/MCP_SERVER.md).

## Prerequisites

- **Windows** (required; uses Win32 GDI, DirectWrite, WebView2, and Windows Media OCR APIs)
- **Node.js 22+** and `npm`
- **Rust stable toolchain** (1.97+, edition 2024)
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

[![CI](https://github.com/Azornes/visiglot/actions/workflows/ci.yml/badge.svg)](https://github.com/Azornes/visiglot/actions/workflows/ci.yml)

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

- `src/` — React 19 frontend (TypeScript, Vite 8, TailwindCSS v4): OCR, Subtitles/Dubbing, Audiobooks, Chat, History, Benchmarks, Settings
- `src/shared-ui/` — Reusable presentational UI submodule ([`Azornes/shared-ui`](https://github.com/Azornes/shared-ui))
- `src-tauri/` — Tauri 2 Rust backend, audio/DSP pipeline, `audio.cpp` integration, QuickJS host, and IPC commands
- `ocr_translator_sdk/` — Shared C-ABI plugin SDK crate (`abi_stable`)
- `crates/plugins/` — 27 native Rust plugin crates
- `extensions/` — QuickJS JavaScript OCR and translator extensions
- `scripts/` — i18n/IPC generators, MCP server, and verification scripts
- `docs/` — Additional guides ([MCP server](docs/MCP_SERVER.md))

## Contributing & Security

- Read [CONTRIBUTING.md](CONTRIBUTING.md), [GOVERNANCE.md](GOVERNANCE.md), and the [Code of Conduct](CODE_OF_CONDUCT.md) before opening a pull request.
- Ideas and questions belong in [GitHub Discussions](https://github.com/Azornes/visiglot/discussions); bugs go to [Issues](https://github.com/Azornes/visiglot/issues).
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Azornes.
