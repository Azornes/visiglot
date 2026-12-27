### Fixed

- **Windows startup crash (`tauri-plugin-updater`)**: added `plugins.updater` (`pubkey: ""`, `endpoints: []`) to `src-tauri/tauri.conf.json` so `tauri-plugin-updater` initializes cleanly instead of panicking with exit code `101` when `VISIGLOT_UPDATER_PUBKEY` is not set.
- **WebDriver / custom WebView2 flags**: preserved pre-existing `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` tokens via `merge_webview2_browser_args` in `src-tauri/src/main.rs` and `src-tauri/src/lib.rs`.
