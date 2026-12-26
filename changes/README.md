# Changelog Fragments

To prevent merge conflicts when multiple pull requests touch release notes at the same time, Visiglot uses one small fragment file per PR in `changes/` instead of editing a shared `CHANGELOG.md` `[Unreleased]` section.

## Creating an Entry

```bash
node scripts/changelog.mjs new Fixed
# or with an explicit slug:
node scripts/changelog.mjs new Added my-feature-name
```

Allowed headings:

- `### Added`
- `### Changed`
- `### Deprecated`
- `### Removed`
- `### Fixed`
- `### Security`

## Format Example

```markdown
### Fixed

- **OCR overlay clipping on RTL layouts** ([#123](https://github.com/Azornes/visiglot/issues/123)): keep bounding labels inside the viewport when Arabic (`ar`) is active.
```

## Validation & Release Preview

```bash
# Validate all fragments
node scripts/changelog.mjs check

# Print aggregated unreleased notes for a release draft
node scripts/changelog.mjs show
```

At release time, notes from `changes/*.md` are collected with `show`, published in the release notes, and cleared out in the release commit.
