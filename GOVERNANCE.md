# Governance

How Visiglot is maintained today: who decides, how changes land, and how contributions are handled.

## Roles

- **Maintainer:** `@Azornes` created Visiglot and currently maintains it alone. The maintainer reviews changes, merges pull requests, manages version tags, and publishes releases.
- **Contributors:** anyone who reports bugs, proposes ideas in Discussions, improves translations, tests builds, or submits pull requests. See [CONTRIBUTING.md](CONTRIBUTING.md).
- **Translators:** contributors improving the 4 supported UI locales (`en`, `pl`, `de`, `ar`, including RTL layout checks for Arabic). See [CONTRIBUTING_TRANSLATIONS.md](CONTRIBUTING_TRANSLATIONS.md).

Everyone participating in the project is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## How Decisions Are Made

The maintainer makes final decisions on scope, architecture, and merges. Proposals happen in the open:

- **Bugs and crashes:** [Issues](https://github.com/Azornes/visiglot/issues)
- **Ideas, feature proposals, and questions:** [Discussions](https://github.com/Azornes/visiglot/discussions)
- **Concrete changes:** Pull Requests

Current priorities are tracked in [ROADMAP.md](ROADMAP.md).

Requests are evaluated against Visiglot's core principles:

- **Local-first and privacy-respecting:** user API keys remain local, settings backups redact secrets by default, and the live MCP bridge stays opt-in on loopback (`127.0.0.1`) with a bearer token.
- **Consistent UX and localization:** semantic CSS variables across dark/light themes, proportional typography scaling, and parity across `en`, `pl`, `de`, and `ar` (RTL-safe).
- **Small, reviewable changes:** one fix or feature per PR. Large feature PRs without prior agreement in Discussions or an Issue may be asked to change approach or closed.
- **Supply-chain safety:** native `.dll` plugins, QuickJS extensions, CI workflows, build scripts, and dependency updates receive stricter review.

## How Changes Land

1. Open-ended feature ideas start in Discussions (or an agreed Issue) before implementation.
2. Pull requests must pass required CI checks (`CI gate`, which aggregates frontend checks and Rust backend checks when backend files change).
3. Automated read-only checks (`PR description`, `PR files`, `Supply chain`) inspect PR metadata and changed git objects strictly from `master` (never executing PR code) to verify `Verified:` / `Not verified:`, changelog fragments in `changes/`, absence of conflict markers/local paths/secrets/Trojan Source payloads, and screenshots for UI changes (auto-drafting outside PRs missing screenshots until updated).
4. Static security analysis (`CodeQL` for `actions`, `javascript-typescript`, and `rust`) and weekly `OpenSSF Scorecard` monitor repository health.
5. Pull requests are reviewed against [REVIEW.md](REVIEW.md) as it exists on `master`, never the PR's copy.
6. Changes affecting `.github/`, `scripts/`, `Cargo.toml`, `package.json`, `catalog.json`, native plugins, QuickJS extensions, or `src/shared-ui` are read line-by-line before merging.
7. Maintainers can trigger manual unsigned Windows test installers via `PR Test Build` (`workflow_dispatch`). `E2E Smoke` runs `scripts/e2e-smoke.mjs` against production `vite preview` as part of `CI gate` when frontend/E2E files change. Automated hygiene workflows cancel obsolete runs on closed PRs, close inactive `needs info` issues after 14 days (auto-reopening on reporter reply), and minimize obvious malware/ClickFix lures posted in comments.

## AI-Assisted Contributions

AI-assisted pull requests are welcome, provided the human contributor:

- Understands and stands behind every line changed
- Writes the short summary in their own words and discloses AI usage in the PR template
- Tests the change and fills in `Verified:` / `Not verified:` accurately (with screenshots for UI changes)

Unverified, unfocused, or bulk AI-generated PRs may be closed without detailed review.

## Releases & Security

- Releases are built and drafted via GitHub Actions from protected `v*` tags. See [RELEASING.md](RELEASING.md).
- Security vulnerabilities are reported privately as described in [SECURITY.md](SECURITY.md).

## Single-Maintainer Note

Visiglot is currently a single-maintainer project. Review times vary based on availability. Because Visiglot is released under the [MIT License](LICENSE), anyone is free to fork and maintain their own variant if their needs diverge from upstream.
