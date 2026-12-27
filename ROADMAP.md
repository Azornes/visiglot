# Visiglot Roadmap

Living overview of Visiglot's current priorities and areas where contributions are welcome.
Open-ended feature ideas start in [GitHub Discussions](https://github.com/Azornes/visiglot/discussions) before opening a large pull request.

## Current State (`v3.1.3`)

- **Strict WebView2 CSP & CI-gated E2E (`57188bd`)**: enforced strict `app.security.csp` in `src-tauri/tauri.conf.json` (moved inline boot script to `public/boot.js`) and promoted the Chromium E2E Smoke suite into `CI gate`
- **Zero-warning native plugin baseline (`16bc947`)**: cleared all `clippy` warnings across all 27 native plugins in `crates/plugins/` and documented standalone per-plugin release builds in [CONTRIBUTING.md](CONTRIBUTING.md)
- **Official `pocket-tts` binary migration (`1f1e7c1`)**: migrated `crates/plugins/pocket_tts` to the official `kyutai-labs/pocket-tts` CLI binary, dropping the heavy Rust `candle-core` / `intel-mkl-src` dependency tree
- **Windows desktop WebView2 smoke test (`1de118f`, `704d368`, `71cc7ff`)**: added direct WebView2 CDP desktop smoke verification (`scripts/e2e-desktop-smoke.mjs`, `.github/workflows/e2e-desktop.yml`), preserved `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` for WebDriver, and added default `plugins.updater` config
- **Modular E2E suite (`096795b`+)**: split Chromium smoke coverage into isolated specs under `scripts/e2e/specs/` (including production CSP + secondary windows, persistence, 4-locale sweep, RTL views audit, and Polish AltGr shortcut guard)
- **Governance & supply-chain hardening**: `REVIEW.md`, `CODEOWNERS`, `SECURITY.md`, `RELEASING.md`, `CONTRIBUTING_TRANSLATIONS.md`, `CodeQL` (`actions`, `javascript-typescript`, `rust`), `OpenSSF Scorecard`, `Supply chain` scanner, `PR files` checker, `PR description` gate, `cargo fmt --all -- --check`, and version consistency checks
- **Dependency modernization**: upgraded direct Cargo crates (including `windows 0.101`, `tokenizers 1.0`, `dirs 7`, `tokio-tungstenite 0.30`, `base64 0.23`, `sha2 0.11`, `rusqlite 0.44`, `rquickjs 0.15`, `tauri 2.13`) and hash-pinned E2E tooling (`.github/e2e/package-lock.json`)

## Near-Term Priorities

- **Finalize & publish `v3.1.3`**: smoke-test the Windows release installer, verify `SHA256SUMS.txt`, and publish per [RELEASING.md](RELEASING.md)
- **Documentation & extension hygiene**: maintain architecture, plugin SDK, QuickJS extension, and `audio.cpp` pipeline guides (`docs/`) alongside automated extension validation (`scripts/check-extensions.mjs`)
- **Backend modularization**: keep large Tauri command handlers (such as `src-tauri/src/commands/audio_commands/`) cleanly split into focused submodules

## Medium-Term / Help Wanted

- **Windows code signing**: explore OSS Authenticode signing (such as SignPath.io) to eliminate Windows SmartScreen warnings on release installers
- **Translations & RTL polish**: ongoing accuracy and layout checks across `en`, `pl`, `de`, and Arabic (`ar` RTL) per [CONTRIBUTING_TRANSLATIONS.md](CONTRIBUTING_TRANSLATIONS.md)
- **Desktop E2E expansion**: grow real WebView2 CDP smoke coverage in `scripts/e2e-desktop-smoke.mjs` for native GDI capture, clipboard watcher, and global hotkeys
- **Community plugins & QuickJS providers**: expand OCR and translation coverage via `ocr_translator_sdk` or `extensions/` providers

## Principles & Out of Scope

- **Windows-first desktop scope**: relies on Win32 GDI, DirectWrite, WebView2, and Windows Media OCR; cross-platform ports are not currently planned
- **Local-first privacy**: API keys remain local, backups redact secrets by default, and the live MCP bridge stays opt-in on loopback (`127.0.0.1`) with bearer auth
- **Small, reviewable PRs**: one fix or feature per PR; read [CONTRIBUTING.md](CONTRIBUTING.md) and [REVIEW.md](REVIEW.md) before submitting
