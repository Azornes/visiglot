# QuickJS Extensions (`extensions/`)

Visiglot supports dynamic JavaScript extensions executed in QuickJS (`rquickjs` `0.15` with `futures`) so OCR and translation providers can be added or edited without recompiling the desktop app.

For author-facing examples and helper signatures, see [`extensions/README.md`](../extensions/README.md).

## Directory Layout

- `extensions/ocr/` — 1 directory (`example-template`; community OCR extensions such as `ocr_space` live in `Azornes/visiglot-community-plugins` and install via Marketplace)
- `extensions/translators/` — 9 directories (8 official/local/academic API providers plus `example-template`; 21 unofficial web-scraper/proxy extensions live in `Azornes/visiglot-community-plugins`)
- User override location: `%LOCALAPPDATA%/visiglot/extensions/{ocr,translators}/`

The loader (`src-tauri/src/dynamic_extensions/loader.rs`) also checks `../extensions`, `<exe>/extensions`, and `<exe>/resources/extensions` (with fallback to the legacy `ocr-subtitle-translator/extensions` directory when the new user directory does not yet exist).

## Runtime Architecture (`src-tauri/src/dynamic_extensions/`)

| Module | Responsibility |
| --- | --- |
| `loader.rs` | Discovers extensions, parses `manifest.json`, loads `provider.js` (with `index.js` fallback) |
| `manifest.rs` | Defines `DynamicExtensionManifest` and `DynamicExtensionInfo` |
| `manager.rs` | Manages active providers and reload lifecycle |
| `store.rs` | Stores resolved extensions and configuration state |
| `runtime/fetch_bridge.rs` | Bridges `context.fetch(url, options)` to Rust `reqwest` and exposes `context.userAgent` |
| `runtime/module_exec.rs` | Evaluates ESM/script modules and invokes exported entrypoints |
| `runtime/polyfills.rs` | Installs JS helpers (`rot13`, `btoa`, `atob`, `md5`, `URL`, `encodeURIComponent`, `decodeURIComponent`, console forwarding) |

## `manifest.json` & `provider.js` Contract

Each extension directory contains:

1. **`manifest.json`**: parsed into `DynamicExtensionManifest` (`camelCase` with selected `snake_case` aliases):
   - Required: `id`, `name`
   - Optional metadata & defaults: `version` (`"1.0.0"`), `description`, `author`, `enabled` (`true`), `priority` (`100`), `supportedLanguages`, `configSchema`, `permissions`, `specialization`, `highlights`, `proTip`, `bestFor`, `weaknesses`, `executionType`, `categoryLabel`, `recommendedUseCases`
2. **`provider.js`** (preferred; `index.js` kept as legacy fallback):
   - Translator providers export default `{ async translate(text, fromLang, toLang, context) { ... } }`.
   - OCR providers export default `{ async recognize(imageBase64, lang, context) { ... } }`.

Refer to [`extensions/README.md`](../extensions/README.md) for complete starter templates.

## Sandbox & Security Boundaries

- **JS Isolation**: Scripts execute inside an isolated QuickJS runtime with no direct Node.js, filesystem, or subprocess APIs. Only explicitly injected globals (`context.fetch`, `context.userAgent`, `console.*`, and encoding/URL helpers) are exposed.
- **Outbound HTTP via Rust**: `context.fetch` executes requests through `reqwest` with caller-supplied `method`, `headers`, `body`, and `timeout` (default 60 s), returning status, final URL, response body, headers, and cookie pairs.
- **Trust Model**: Extensions can send user text or OCR images to any endpoint they call and consume provider secrets declared in `configSchema`. Only install extensions from trusted sources and review `provider.js` before enabling them.

## Validation & Testing

```bash
# Static manifest & entrypoint validation across extensions/
node scripts/check-extensions.mjs

# Rust loader, runtime helper, and ESM evaluation tests
cargo test --manifest-path src-tauri/Cargo.toml --lib dynamic_extensions
```

For native performance-critical, OS-hook, or local ONNX/GGUF providers, see [Native Plugin Development](PLUGIN_DEVELOPMENT.md).
