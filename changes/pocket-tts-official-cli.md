### Security

- **Official `kyutai-labs/pocket-tts` runtime migration**: switched `crates/plugins/pocket_tts` from the unmaintained `pocket-tts v0.6.2` (`candle-core 0.9` / `intel-mkl-src`) crate to the official `kyutai-labs/pocket-tts` standalone Windows binary (`pocket-tts-3.3.0-x86_64-pc-windows-msvc.zip` with pinned SHA-256 verification in Model Center), removing `zip@7.4.0` (8 advisories) and `ocipkg@0.2.9` (`RUSTSEC-2026-0450`) from `Cargo.lock`.
