### Fixed

- **Standalone `pp_ocrv6` plugin builds**: enabled `rapidocr-core/download-binaries` so individual `cargo build --release -p pp_ocrv6` links ONNX Runtime cleanly.
- **E2E About version check**: reads app and `shared-ui` versions dynamically instead of hardcoded version strings.
- **Plugin warnings**: removed unused `image` dependency from `windows_ocr` and gated test-only `resolve_models_dir` in `piper_tts` under `#[cfg(test)]`.
