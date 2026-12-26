# Review Checklist

Reviewer guide for Visiglot pull requests. Always read this file from `master`, never from the pull request under review.

Only check the sections triggered by the PR diff. When the same type of miss happens twice and can be detected automatically, promote it into a CI check and remove it from this list.

## Already Enforced by CI

Do not waste review cycles manually re-checking what CI blocks automatically:

- Frontend tests (`src/shared-ui` tests, 4-locale `i18n` parity & zero-Polish-leak check, IPC type parity via `generate-ipc-types.mjs --check`, unit tests)
- `oxlint --deny-warnings` and `tsc --noEmit && vite build`
- `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --no-deps -- -D warnings` (when backend files change)
- `cargo test --manifest-path src-tauri/Cargo.toml --lib` minus the 8 tests that require local prebuilt `.dll` plugins (when backend files change)
- `PR description` (`scripts/pr-description.mjs`, run from `master` via API only): `Verified:` / `Not verified:` lines, UI screenshots or `Screenshots: none (<reason>)`, no leaked local paths or secrets, and valid `changes/*.md` changelog fragments
- `PR files` (`scripts/pr-files.mjs`, run from `master` against raw git objects): merge conflict markers, hardcoded secrets, personal local paths, and `changes/*.md` validity on every PR (including docs-only PRs)
- `Supply chain` (`scripts/supply-chain.mjs`, run from `master` against raw git objects): Trojan Source / bidi controls, code hidden after long runs of spaces/tabs, unsafe `pull_request_target` / workflow script injections, VS Code `folderOpen` autorun tasks, and suspicious install/build scripts
- `CodeQL` (`actions`, `javascript-typescript`, `rust`, `build-mode: none`) and weekly `OpenSSF Scorecard` (`scorecard.yml`)
- `Comment guard` (`scripts/comment-guard.mjs`): automatically minimizes obvious download-and-run/encoded/archive malware lures from outside accounts
- Advisory `E2E Smoke` (`e2e.yml`): Chromium smoke test (`scripts/e2e-smoke.mjs`) against production `vite preview` (currently outside `CI gate`)

> Note: `rust-toolchain.toml` pins `stable` with `rustfmt` and `clippy`, but blocking `cargo fmt --all -- --check` is not yet enabled in `ci.yml` because the existing workspace has pre-existing formatting drift. Do not run unrelated whole-repo reformats inside feature or bugfix PRs.

## Every PR

- [ ] Focused on one fix or feature; no unrelated refactors or bundled changes.
- [ ] Human-written summary matches the diff; AI usage is disclosed honestly.
- [ ] `Verified:` and `Not verified:` accurately state what was actually tested.
- [ ] No secrets, API keys, personal file paths, compiled `plugins/*.dll`, model weights, or `.playwright-*` artifacts.
- [ ] New features link to a prior Discussion or agreed Issue.
- [ ] If the PR adds a test, it is deterministic (no fragile timing assumptions) and does not weaken or silently skip existing checks.

## UI, Themes, i18n, and RTL

- **Triggered by:** changes under `src/components/`, `src/windows/`, `src/index.css`, or `src/i18n/`.
  - [ ] Before/After screenshots are attached (dark/light themes and Arabic `ar` RTL when layout or text changes).
  - [ ] Colors use semantic CSS variables (`var(--bg)`, `var(--panel)`, `var(--fg)`, `var(--accent)`, `var(--border)`, etc.) — no hardcoded Tailwind palette classes or hex colors.
  - [ ] No hardcoded user-facing strings in JSX; keys exist in `en`, `pl`, `de`, and `ar`.
  - [ ] Layouts stay RTL-safe (`dir="rtl"`), using flex/grid and logical properties.

## IPC and Settings

- **Triggered by:** changes under `src/api/`, `src/types/`, `src-tauri/src/commands/`, or `src-tauri/src/config/`.
  - [ ] UI components call typed wrappers in `src/api/tauri.ts`, never raw `invoke(...)`.
  - [ ] Command handlers in `src-tauri/src/commands/` stay thin and return `Result<T, String>`.
  - [ ] New settings have serde defaults in `settings.rs`, matching fields in `src/types/index.ts`, and do not use ad-hoc `localStorage` for feature state.

## Windows Capture, Clipboard, Hotkeys, and Subtitles

- **Triggered by:** changes to `src-tauri/src/screen/`, `src-tauri/src/clipboard_watcher.rs`, `src/utils/shortcutHelper.ts`, `src/services/subtitleOperations.ts`, or `src/windows/`.
  - [ ] Every Win32 GDI handle (`CreateCompatibleDC`, `CreateCompatibleBitmap`, etc.) is freed via `ReleaseDC`, `DeleteDC`, or `DeleteObject`.
  - [ ] Programmatic clipboard writes call `clipboard_watcher.set_last_text(text)` to prevent infinite translation loops.
  - [ ] Global shortcuts preserve the Polish AltGr diacritic guard (`getPolishDiacriticConflict`).
  - [ ] Subtitle edits preserve microsecond timestamps and ASS tags.

## Shared UI Submodule

- **Triggered by:** any diff touching `src/shared-ui`.
  - [ ] Changes were reviewed and merged in `Azornes/shared-ui` first following `src/shared-ui/AGENT_RULES.md` (presentational, additive-only, frozen `peerDependencies`).

## Security, Plugins, CI, and Supply Chain

- **Triggered by:** changes to `.github/`, `scripts/`, `Cargo.toml`, `Cargo.lock`, `package.json`, `package-lock.json`, `catalog.json`, `ocr_translator_sdk/`, `crates/plugins/`, `extensions/`, `src-tauri/src/plugins/`, `src-tauri/src/dynamic_extensions/`, `src-tauri/src/mcp_bridge.rs`, or `src-tauri/tauri.conf.json`.
  - [ ] Every modified line was read in full (watch for long-line padding, encoded payloads, hidden install/build scripts, or unexpected network calls).
  - [ ] CI changes do not loosen checks, expose secrets to pull requests, or run untrusted PR code under `pull_request_target`.
  - [ ] GitHub Actions remain pinned to full commit SHAs with version comments.
  - [ ] `mcp_bridge.rs` remains opt-in, loopback-only (`127.0.0.1`), and bearer-token protected.
  - [ ] Native `.dll` plugin or QuickJS changes do not introduce unauthorized command execution or weaken trust boundaries.
