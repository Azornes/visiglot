# Native Plugin Development (`ocr_translator_sdk`)

Visiglot loads compiled native `.dll` plugins through the `ocr_translator_sdk` crate using `abi_stable` (`0.11.3`) for ABI-safe dynamic dispatch across Rust builds.

## SDK Traits & Frozen C-ABI

`ocr_translator_sdk/src/lib.rs` defines 5 `#[sabi_trait]` interfaces (`Send + Sync`):

| Trait | Capability | Core Methods |
| --- | --- | --- |
| `OcrEngine` | OCR | `init(config_json)`, `recognize(rgba_ptr, width, height)` |
| `TranslatorEngine` | Translation | `init(config_json)`, `translate(text, from, to)` |
| `SpeechEngine` | Speech-to-Text | `init(config_json)`, `transcribe(audio_bytes, format, lang)` |
| `TextHookEngine` | Game Text Hook | `init`, `list_processes`, `attach`, `detach`, `poll_text`, `is_attached` |
| `TtsEngine` | Text-to-Speech | `init(config_json)`, `synthesize(text, lang, voice)` |

The root module `PluginModule` uses `#[sabi(kind(Prefix(prefix_ref = PluginModule_Ref)))]` with `#[sabi(last_prefix_field)]` on `create_translator` so new optional fields remain appended without breaking older compiled `.dll` plugins. Do not reorder existing trait methods or prefix fields.

For rich TTS calls (voice cloning, seed, reference audio, style prompts), pass additive JSON via `TtsRequestMetadata` instead of changing the `TtsEngine` vtable or reloading `.dll` files.

## Exporting a Plugin (`export_visiglot_plugin!`)

Single-capability plugins use the `export_visiglot_plugin!` macro instead of handwriting `plugin_name`, `create_*`, and `get_library` boilerplate:

```rust
use abi_stable::std_types::{RBoxError, RResult, RStr, RString};
use ocr_translator_sdk::{TranslatorEngine, export_visiglot_plugin};

#[derive(Default)]
struct MyTranslator;

impl TranslatorEngine for MyTranslator {
    fn init(&mut self, _config_json: RStr<'_>) -> RResult<(), RBoxError> {
        RResult::ROk(())
    }

    fn translate(
        &self,
        text: RStr<'_>,
        _from: RStr<'_>,
        _to: RStr<'_>,
    ) -> RResult<RString, RBoxError> {
        RResult::ROk(RString::from(text.as_str()))
    }
}

export_visiglot_plugin!(name: "My Translator", translator: MyTranslator::default());
```

Supported capability arms: `ocr`, `translator`, `speech`, `text_hook`, and `tts`.

## Workspace Layout (`crates/plugins/`)

All 23 workspace member plugins live under `crates/plugins/` (listed in root `Cargo.toml`):

- **Translation**: `deepl_translator`, `custom_llm_translator`, `opus_mt_translator`, `grok_translator` (optional unofficial `google_free_translator` moved to `Azornes/visiglot-community-plugins`)
- **OCR & Layout**: `windows_ocr`, `tesseract_ocr`, `rapid_ocr`, `pp_ocrv6`, `pp_doclayout`, `mirage_ocr`, `baidu_ocr`, `capture2text_ocr`, `google_vision_ocr`
- **Speech (STT)**: `groq_whisper`, `openai_whisper`, `custom_whisper`, `chrome_speech`, `whistle_stt`
- **TTS**: `piper_tts`, `pocket_tts` (official `kyutai-labs/pocket-tts` binary wrapper), `openai_tts`, `custom_http_tts`
- **Utilities**: `text_hooker`

## Standalone Builds, Clippy & Testing

Build each native plugin **individually** rather than passing multiple `-p` flags at once. Combined workspace builds unify optional Cargo features on `ocr_translator_sdk` and inflate small `.dll` artifacts (for example, `windows_ocr.dll` grows from ~366 KB to ~24 MB).

```bash
# Build a single release plugin and install locally
cargo build --release -p <plugin_name>
cp target/release/<plugin_name>.dll plugins/<plugin_name>.dll

# Lint a plugin (all plugins maintain a zero-warning clippy baseline)
cargo clippy -p <plugin_name> --all-targets -- -D warnings

# Run SDK unit tests
cargo test -p ocr_translator_sdk

# Verify dynamic ABI loading against rebuilt local plugins/*.dll files
cargo test --manifest-path src-tauri/Cargo.toml --lib plugins::manager::tests
```

`NativePluginManager::get_plugin_directories()` (`src-tauri/src/plugins/manager.rs`) scans `plugins/`, `../plugins/`, `target/debug/`, the `plugins/` folder beside the executable, and `%LOCALAPPDATA%/visiglot/plugins` (plus the legacy `ocr-subtitle-translator/plugins` path if present).

Note: 8 tests in `src-tauri/src/plugins/manager.rs` expect prebuilt `plugins/*.dll` files locally and are skipped on clean CI runners.

## Security Boundaries

- **Native `.dll` plugins are unsandboxed**: they execute in-process with the same OS permissions as Visiglot. Only install plugins built from trusted source code.
- **No committed binaries or secrets**: never commit `plugins/*.dll` binaries, model weights, or API keys to the repository.
- **Anti-cheat awareness**: `HookProcessInfo` exposes `is_anticheat_protected` and `anticheat_name` so `text_hooker` surfaces protections instead of attempting unsafe attachment.
- **Subprocess flags**: use `ocr_translator_sdk::apply_no_window_flag` (or `run_cli_ocr_temp_png`) so Windows CLI wrappers do not spawn console windows and always clean up temp files via `TempFileGuard`.

For lightweight HTTP-based OCR and translation providers that do not need native code, see [QuickJS Extensions](QUICKJS_EXTENSIONS.md).
