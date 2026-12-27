# Visiglot Roadmap

Living overview of Visiglot's current priorities and areas where contributions are welcome.
Open-ended feature ideas start in [GitHub Discussions](https://github.com/Azornes/visiglot/discussions) before opening a large pull request.

## Done Recently

- Open-source governance, review checklist (`REVIEW.md`), `CODEOWNERS`, `SECURITY.md`, `RELEASING.md`, and `CONTRIBUTING_TRANSLATIONS.md`
- Automated CI and supply-chain protections: `CI gate` (frontend, `cargo fmt --all -- --check`, `clippy`, unit tests, SDK & 27 plugins), `CodeQL` (`actions`, `javascript-typescript`, `rust`), `OpenSSF Scorecard`, `Supply chain` scanner, `PR files` checker, `PR description` gate, `PR Labeler`, `Comment guard`, `Needs info`, and advisory `E2E Smoke`
- Upgraded 15 direct Cargo crates (including `windows 0.101`, `tokenizers 1.0`, `dirs 7`, `tokio-tungstenite 0.30`, `base64 0.23`, `sha2 0.11`, `rusqlite 0.44`, `rquickjs 0.15`, `tauri 2.13`) and hash-pinned E2E tooling (`.github/e2e/package-lock.json`)
- Resolved all real `CodeQL` alerts across JS/TS, Actions, and Rust

## Near-Term Priorities

- **Release `v3.1.1`**: smoke-test the drafted Windows release installer, verify `SHA256SUMS.txt`, and publish per [RELEASING.md](RELEASING.md)
- **Plugin quality & DX**: clean up remaining `clippy` warnings across `crates/plugins/` and document standalone per-plugin release builds in `CONTRIBUTING.md`
- **E2E reliability**: track `.github/workflows/e2e.yml` across PRs before deciding whether to promote it into `CI gate`

## Medium-Term / Help Wanted

- **WebView2 CSP hardening**: replace `"csp": null` in `src-tauri/tauri.conf.json` with a tested policy compatible with the inline boot script in `index.html`, transparent overlays (`game-hud`, `quick-popup`), local media previews, and loopback endpoints
- **Upstream `pocket-tts` tracking**: monitor `pocket-tts` releases to pick up newer `candle-core` (`zip`) and `intel-mkl-src` (`ocipkg`) versions once published on crates.io
- **Windows code signing**: explore OSS Authenticode signing (such as SignPath.io) to eliminate Windows SmartScreen warnings on release installers
- **Translations & RTL polish**: ongoing accuracy and layout checks across `en`, `pl`, `de`, and Arabic (`ar` RTL) per [CONTRIBUTING_TRANSLATIONS.md](CONTRIBUTING_TRANSLATIONS.md)

## Principles & Out of Scope

- **Windows-first desktop scope**: relies on Win32 GDI, DirectWrite, WebView2, and Windows Media OCR; cross-platform ports are not currently planned
- **Local-first privacy**: API keys remain local, backups redact secrets by default, and the live MCP bridge stays opt-in on loopback (`127.0.0.1`) with bearer auth
- **Small, reviewable PRs**: one fix or feature per PR; read [CONTRIBUTING.md](CONTRIBUTING.md) and [REVIEW.md](REVIEW.md) before submitting
