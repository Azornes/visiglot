# Releasing Visiglot

Checklist for maintainers cutting a new Visiglot release from `master`.

## Prerequisites

- Only repository maintainers can push protected `v*` release tags (enforced by the `Protect release tags` GitHub ruleset: no deletion, no force-push, no update).
- All CI checks (`CI gate`, `CodeQL`, `Supply chain`, `PR files`) must be green on `master`.
- Confirm `src/shared-ui` points to the intended commit on `Azornes/shared-ui` (`main`).

## 1. Review Changelog Fragments

Verify and preview unreleased fragments collected in `changes/`:

```bash
node scripts/changelog.mjs check
node scripts/changelog.mjs show
```

If any fragments are missing or need edits, update them via a normal PR before tagging.

## 2. Bump Version Numbers

Update the version consistently across:

- `package.json` (`"version"`)
- `package-lock.json` (`"version"` and `packages[""].version`)
- `src-tauri/Cargo.toml` (`version`) and `Cargo.lock`
- `src-tauri/tauri.conf.json` (`"version"`)
- `README.md` (version badge)
- `src/App.tsx` and `src/components/settings/SettingsView.tsx` (`VISIGLOT_APP_VERSION` fallback)

Verify all locations match automatically with `npm run test:version` (also included in `npm test`).

Run verification locally:

```bash
npm test && npm run lint && npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

## 3. Tag and Build

1. Commit the version bump on `master` (or merge via PR) and wait for CI to pass.
2. Create and push an annotated tag matching `v__VERSION__`:
   ```bash
   git tag -a vX.Y.Z -m "Visiglot vX.Y.Z"
   git push origin vX.Y.Z
   ```
3. GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)) automatically:
   - Runs `npm test && npm run lint`
   - Generates release notes from `changes/*.md` (plus the Windows SmartScreen note)
   - Builds the Windows release installer and creates a **draft** GitHub release
   - Uploads `SHA256SUMS.txt` alongside the `.exe` / `.msi` installer artifacts

## 4. Verify & Publish Draft Release

1. Download the draft installer from GitHub Releases and verify its SHA-256 hash matches `SHA256SUMS.txt`.
2. Smoke-test installation and startup on Windows (note: binaries are currently unsigned, so Windows Defender SmartScreen may show an "Unknown publisher" prompt).
3. Review the auto-generated release notes, edit if needed, and publish the release.
4. In a follow-up cleanup commit, remove consumed `changes/*.md` fragments (keep `changes/README.md`).
