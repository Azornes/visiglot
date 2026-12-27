# Contributing to Visiglot

Thank you for your interest in contributing. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md) and see [GOVERNANCE.md](GOVERNANCE.md) for how decisions and merges are handled.

## Before You Start Coding

- **Bug fixes** are always welcome — check existing [Issues](https://github.com/Azornes/visiglot/issues) and open PRs first to avoid duplicate work.
- **New features & ideas:** start in [GitHub Discussions](https://github.com/Azornes/visiglot/discussions) (or an agreed Issue) before building a large change. Feature PRs without prior alignment may be asked to change approach or closed.
- **One change per PR:** keep pull requests small and focused on a single fix or feature.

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
- **Shared UI submodule (`src/shared-ui`)**: Do not commit unrelated submodule pointer updates here. Read `src/shared-ui/AGENT_RULES.md` and submit shared UI changes to [`Azornes/shared-ui`](https://github.com/Azornes/shared-ui) first.
- **Plugins & Extensions**: Native `.dll` plugins live in `crates/plugins/` (targeting `ocr_translator_sdk`); JS scrapers live in `extensions/`. Never commit compiled `plugins/*.dll` binaries, models, or secrets.

### Building Native Plugins Locally

Build each native plugin individually rather than passing multiple `-p` flags at once (a combined workspace build unifies optional features on `ocr_translator_sdk` and inflates small DLLs — for example `windows_ocr.dll` grows from ~366 KB to ~24 MB):

```bash
cargo build --release -p <plugin_name>
cp target/release/<plugin_name>.dll plugins/<plugin_name>.dll
```

Run `cargo test --manifest-path src-tauri/Cargo.toml --lib plugins::manager::tests` locally to verify ABI loading against the rebuilt `.dll` files.

## Verification Before Opening a PR

```bash
# Frontend (includes shared-ui, i18n parity, IPC parity, unit tests)
npm test && npm run lint && npm run build

# Modular browser E2E suite (runs against E2E_BASE_URL, default http://localhost:3000)
# List specs: node scripts/e2e-smoke.mjs --list
# Run one spec: E2E_BASE_URL=http://127.0.0.1:3000 node scripts/e2e-smoke.mjs --spec=windows-and-csp
npm run test:e2e

# Rust backend
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --no-deps -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Note: 8 tests in `src-tauri/src/plugins/manager.rs` expect prebuilt `plugins/*.dll` files locally and are skipped on clean CI runners. All other backend tests and clippy checks run in CI.

## Pull Requests & Screenshots

- Use the [Pull Request template](.github/PULL_REQUEST_TEMPLATE.md) and write a short summary in your own words.
- Attach **Before / After screenshots** for any visible UI change (include dark/light themes and Arabic `ar` RTL when layout or text changes). For backend/CI/docs-only changes, write `Screenshots: none (<reason>)`. External PRs changing UI files without screenshots or a `Screenshots: none (<reason>)` note are automatically labeled `needs-screenshots` and moved to draft until updated.
- Fill in `Verified:` and `Not verified:` honestly — do not skip verification notes.
- For user-visible changes, add a changelog fragment in [`changes/`](changes/README.md) with `node scripts/changelog.mjs new <Added|Changed|Deprecated|Removed|Fixed|Security>` instead of editing a shared changelog file.
- **AI-assisted PRs** are welcome when disclosed in the PR template, understood by the author, and verified against the real app/checks.
- Do not include local paths, credentials, API keys, or browser/Playwright snapshot files.
- See [REVIEW.md](REVIEW.md) for the checklist reviewers use (always read from `master`).
