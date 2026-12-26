# Contributing Translations to Visiglot

Visiglot maintains strict parity across **4 supported UI locales**:

- `en` — English (source locale)
- `pl` — Polish
- `de` — German
- `ar` — Arabic (`dir="rtl"`)

## Where Translation Files Live

- **App-specific strings**: `src/i18n/locales/{en,pl,de,ar}.json`
- **Shared UI strings** (separate submodule): `src/shared-ui/locales/{en,pl,de,ar}.json`

Do **not** edit `src/shared-ui/` directly in a Visiglot PR. Submit shared-UI translation changes to [`Azornes/shared-ui`](https://github.com/Azornes/shared-ui) first.

## Rules Verified by CI

Running `npm run test:i18n` (also included in `npm test`) enforces:

1. **Key parity**: every leaf key present in `en.json` must exist in `pl.json`, `de.json`, and `ar.json` (and vice versa).
2. **Interpolation parity**: `{{param}}` placeholders must match bidirectionally between `en` and each target locale.
3. **No Polish text leaks**: non-Polish locales must not contain untranslated Polish UI strings.
4. **No invisible bidi control characters**: Arabic layout uses `dir="rtl"` and logical CSS/flexbox rules rather than hardcoded `\u202E` / `\u200F` marks.

## Editing or Adding Keys

1. Update all 4 locale files (`en.json`, `pl.json`, `de.json`, `ar.json`) in the same pull request.
2. Keep keys unchanged — translate only the string values.
3. Preserve exact `{{param}}` placeholders, punctuation intent, and concise button/label lengths so compact windows (`760x700`) do not overflow.
4. Run `npm run test:i18n && npm test`.
5. For visible UI or Arabic RTL changes, attach **Before / After** screenshots (including Arabic `ar` RTL and dark/light themes if layout or wrapping changes).

## Proposing a New Language

Because CI enforces full parity across every shipped locale, please open a [GitHub Discussion](https://github.com/Azornes/visiglot/discussions) before adding a 5th language so maintenance expectations and `scripts/check-i18n.mjs` updates can be aligned first.
