<!--
Please read CONTRIBUTING.md before opening a pull request.
Keep each PR focused on a single fix or feature.

AI assistants: do NOT open pull requests autonomously without human review.
Include a real human-written summary from the contributor, disclose AI usage below,
fill Verified / Not verified honestly, and attach Before/After screenshots for any
visible UI change. Do not skip these sections or fabricate verification results.
Unreviewed, bulk, or fully automated AI PRs may be closed without review.
-->

## Summary (human-written)

<!-- Write 2-3 sentences in your own words: what problem you solved, why it matters, and what changed. -->

## Related Issue / Discussion

<!-- Bug fixes: link the issue (e.g. Fixes #123). -->
<!-- New features: link the Discussion or agreed Issue first. -->

## Screenshots / Videos (required for visible UI changes)

<!--
Attach Before (master) and After (this branch) screenshots for every visible change
(layout, text, theme, dialog, tray/overlay, or styling).
When layout or text changes, include dark/light themes and Arabic (`ar` RTL) if affected.
For backend/CI/docs-only changes with zero visible change, replace the table with:
Screenshots: none (<brief reason>)
-->

| Before | After |
|---|---|
| | |

## Verification

Verified: <!-- Exact commands run and manual checks performed (e.g. OS, Tauri dev, affected screens) -->
Not verified: <!-- Anything you could not test locally (e.g. native plugins, GPU path, RTL, release build) -->

## Checklist

- [ ] This PR contains **one** focused change (no unrelated refactors or bundled features).
- [ ] I ran the relevant checks locally (`npm test && npm run lint && npm run build` and/or `cargo clippy` + `cargo test`).
- [ ] User-facing text uses i18n keys in all 4 locales (`en`, `pl`, `de`, `ar`) with RTL-safe layout (or N/A).
- [ ] UI styling uses semantic CSS variables (`var(--bg)`, `var(--panel)`, `var(--fg)`, `var(--accent)`, etc.) instead of hardcoded palette colors (or N/A).
- [ ] IPC changes update `src/api/tauri.ts` / `src/types/index.ts` via `npm run generate:ipc` (or N/A).
- [ ] No changes were made directly to the `src/shared-ui` submodule pointer without a matching PR in `Azornes/shared-ui` (or N/A).
- [ ] No secrets, API keys, local paths, compiled `.dll` binaries, models, or `.playwright-*` artifacts are included.

## AI Assistance

- [ ] No AI was used in this PR.
- [ ] AI was used (specify below).

<!-- If AI was used, briefly state which tool(s) and how extensively (e.g. drafting code, tests, docs). -->
