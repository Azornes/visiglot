# Vendored `velopack` 1.2.161

Local patched copy of `velopack` 1.2.161 (MIT, https://github.com/velopack/velopack) wired via
`[patch.crates-io]` in workspace `Cargo.toml`.

## Applied patches (matching RustyFiles hardening)
1. **Windows / OS certificate store (`Cargo.toml`, `src/download.rs`)**: turns on `ureq`'s
   `platform-verifier` feature and builds `ureq::tls::RootCerts::PlatformVerifier` so update
   checks work behind proxies, filters, and antivirus HTTPS inspection that install root CAs into
   the Windows certificate store.
2. **Custom User-Agent & HTTP refusal details (`src/download.rs`)**: sets
   `User-Agent: Visiglot-Updater/1.0` and keeps up to 512 chars of response body on HTTP >= 400.
3. **Live delta download progress & `PROGRESS_PREPARING` (`src/lib.rs`, `src/manager.rs`)**:
   forwards per-delta progress scaled into `0..=70%`, counts finished packages as `i + 1`, and
   emits `PROGRESS_PREPARING` (`-1`) before spawning `Update.exe patch`.
4. **`zip 9` deduplication (`Cargo.toml`, `src/bundle.rs`)**: upgrades `zip` from `8.6` to `9`
   to share a single `zip` version with `src-tauri` and eliminate `zip 8.6.0` RustSec advisories.
