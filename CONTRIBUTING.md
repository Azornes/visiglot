# Contributing to Visiglot

Thank you for your interest in contributing.

## Setup

1. Clone with submodules:
   ```bash
   git clone --recurse-submodules https://github.com/Azornes/visiglot.git
   cd visiglot
   npm install
   ```
2. Install Rust stable (1.97+) with MSVC Build Tools on Windows and Node.js 22+.
3. Run the app with `npm run tauri dev`.

## Conventions

- **Conventional Commits**: Prefix commit messages with `feat:`, `fix:`, `refactor:`, `perf:`, `docs:`, `test:`, or `chore:`.
- **IPC & Types**: Keep IPC wrappers in `src/api/tauri.ts` and shared models in `src/types/index.ts`. Run `npm run generate:ipc` when adding/changing Tauri commands so `npm run test:ipc` stays green.
- **Theming**: Use semantic CSS variables (`var(--bg)`, `var(--panel)`, `var(--fg)`, `var(--accent)`, `var(--border)`, etc.) instead of hardcoded Tailwind palette colors so all dark/light themes keep working.
- **Localization (`i18n`)**: Do not hardcode user-facing strings in JSX. Add every new key to all 4 locale files (`src/i18n/locales/{en,pl,de,ar}.json`) and keep layouts RTL-safe for Arabic.
- **Shared UI submodule**: Read `src/shared-ui/AGENT_RULES.md` before modifying anything inside `src/shared-ui/`.
- **Plugins & Extensions**: Native `.dll` plugins live in `crates/plugins/` (targeting `ocr_translator_sdk`); JS scrapers live in `extensions/`. Never commit compiled `plugins/*.dll` binaries, models, or secrets.

## Verification Before Opening a PR

```bash
# Frontend (includes shared-ui, i18n parity, IPC parity, unit tests)
npm test && npm run lint && npm run build

# Rust backend
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --no-deps -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Note: 8 tests in `src-tauri/src/plugins/manager.rs` expect prebuilt `plugins/*.dll` files locally and are skipped on clean CI runners. All other backend tests and clippy checks run in CI.

## Pull Requests

- Keep changes focused and small.
- Describe what changed and how you verified it.
- Do not include local paths, credentials, API keys, or browser/Playwright snapshot files.
