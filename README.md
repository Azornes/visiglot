# Visiglot

Desktop application for screen OCR, live translation, and subtitle editing, built with Tauri 2 (Rust) and React 19 (TypeScript, Vite, TailwindCSS).

## Features

- Screen OCR and instant translation using Windows Media OCR, Tesseract, RapidOCR, Baidu AIP, Google Cloud Vision, or QuickJS plugins.
- Subtitle editor for `.ass`, `.ssa`, and `.srt` files, with token-budgeted LLM chunking, context preservation, dual-language merging, and video subtitle extraction.
- Translation via Google Free, DeepL, Grok, and OpenAI-compatible endpoints (ChatGPT, Claude, Ollama, LM Studio), plus a chat assistant for terminology.
- Speech recognition via Groq Whisper, OpenAI Whisper, or Google Web Speech, with voice activity detection and text insertion.
- QuickJS JavaScript extensions for adding translators and OCR engines without recompiling.
- Native C-ABI plugin system using `abi_stable`.

## Development and build

### Prerequisites
- Node.js 20 or newer and npm
- Rust stable toolchain
- Visual Studio C++ Build Tools (MSVC) on Windows

### Quick start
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

### Build and verification
- Frontend checks:
  ```powershell
  npm run lint
  npm run build
  ```
- Rust backend tests and checks:
  ```powershell
  cargo test --manifest-path src-tauri/Cargo.toml --lib
  cargo check --manifest-path src-tauri/Cargo.toml
  ```
- Production desktop package:
  ```powershell
  npm run tauri build
  ```
