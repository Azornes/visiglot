// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

const WEBVIEW2_FAST_ARGS: &str = "--proxy-server=direct:// --proxy-bypass-list=* --disable-features=WinHttpProxyResolver,msWebOOUI,msPdfOOUI,msSmartScreenProtection,msSmartScreenPua,msEdgeTranslate --disable-background-networking --disable-component-update --disable-sync --disable-default-apps --no-first-run --no-default-browser-check";

fn main() {
    println!("[Visiglot::Main] Process started (+0ms)");

    // Heartbeat thread logging every 2 seconds to trace UI thread or network stalls
    std::thread::spawn(|| {
        let start = std::time::Instant::now();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            let elapsed = start.elapsed().as_secs();
            log::info!("[StartupHeartbeat] +{}s elapsed since main()", elapsed);
            if elapsed >= 120 {
                break;
            }
        }
    });

    #[cfg(target_os = "windows")]
    unsafe {
        // Crucial flags to eliminate all Windows WPAD (60s), Edge component update (20s) and background network delays
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", WEBVIEW2_FAST_ARGS);
    }
    app_lib::run();
}
