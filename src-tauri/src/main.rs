// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

const WEBVIEW2_FAST_ARGS: &str = "--proxy-server=direct:// --proxy-bypass-list=* --disable-features=WinHttpProxyResolver,msWebOOUI,msPdfOOUI,msSmartScreenProtection,msSmartScreenPua,msEdgeTranslate --disable-background-networking --disable-component-update --disable-sync --disable-default-apps --no-first-run --no-default-browser-check";

fn main() {
    println!("[Visiglot::Main] Process started (+0ms)");

    #[cfg(target_os = "windows")]
    unsafe {
        // Crucial flags to eliminate all Windows WPAD (60s), Edge component update (20s) and background network delays
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", WEBVIEW2_FAST_ARGS);
    }
    app_lib::run();
}
