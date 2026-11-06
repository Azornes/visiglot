# Visiglot

A high-performance desktop application for screen OCR, live translation, and subtitle processing built with **Tauri 2** (Rust) and **React 19** (TypeScript, Vite 8, TailwindCSS v4).

---

## Features

- **Screen OCR & Instant Translation**: Native Windows Media OCR, Tesseract, RapidOCR, Baidu AIP, Google Cloud Vision, and dynamic QuickJS OCR providers.
- **Subtitle Studio**: Advanced SubStation Alpha (`.ass` / `.ssa`) and SubRip (`.srt`) editor with smart token-budgeted LLM chunking, context preservation, dual-language merging, and video subtitle extraction.
- **AI Translation & Chat**: Multi-engine translation support (Google Free, DeepL, Grok, OpenAI/Claude/Ollama/LM Studio compatible endpoints) and interactive AI assistant for terminology and domain-specific translation queries.
- **Speech Recognition (STT)**: Groq Whisper, OpenAI Whisper, and Google Web Speech dictation with VAD and auto-paste capabilities.
- **Dynamic QuickJS Extensions**: Easily extendable translator and OCR providers written in JavaScript without needing to recompile the native application.
- **Native C-ABI Plugins**: Modular plugin system powered by `abi_stable`.

---

## Development & Build

### Prerequisites
- [Node.js](https://nodejs.org/) (v20+) & `npm`
- [Rust](https://rustup.rs/) (latest stable toolchain)
- Visual Studio C++ Build Tools (MSVC) on Windows

### Quick Start
- Interactive launcher:
  ```powershell
  .\START_MENU.bat
  ```
- Fast dev GUI:
  ```powershell
  .\START_DEV_GUI.bat
  ```
- Or via npm:
  ```powershell
  npm install
  npm run tauri dev
  ```

### Build & Verification
- Frontend checks:
  ```powershell
  npm run lint
  npm run build
  ```
- Rust backend tests & checks:
  ```powershell
  cargo test --manifest-path src-tauri/Cargo.toml --lib
  cargo check --manifest-path src-tauri/Cargo.toml
  ```
- Production desktop package:
  ```powershell
  npm run tauri build
  ```
