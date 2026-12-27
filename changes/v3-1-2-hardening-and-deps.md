### Security

- **Rust security hardening**: re-enabled TLS certificate verification for QuickJS dynamic extensions (`src-tauri/src/dynamic_extensions/manager.rs`), moved Baidu AIP OAuth credentials from GET query parameters into POST form data with redacted error URLs (`crates/plugins/baidu_ocr`), replaced manual loopback URL parsing in `llm_commands.rs` with `reqwest::Url::parse`, and added `CodeQL (rust)`, `OpenSSF Scorecard`, `Supply chain`, and `PR files` read-only scanners.
