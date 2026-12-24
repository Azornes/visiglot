// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

const WEBVIEW2_FAST_ARGS: &str = "--proxy-server=direct:// --proxy-bypass-list=* --disable-features=WinHttpProxyResolver,msWebOOUI,msPdfOOUI,msSmartScreenProtection,msSmartScreenPua,msEdgeTranslate --disable-background-networking --disable-component-update --disable-sync --disable-default-apps --no-first-run --no-default-browser-check";

fn main() {
    println!("[Visiglot::Main] Process started (+0ms)");

    #[cfg(target_os = "windows")]
    unsafe {
        // Crucial flags to eliminate all Windows WPAD (60s), Edge component update (20s) and background network delays
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", WEBVIEW2_FAST_ARGS);

        // Skip implicit Vulkan layers (RTSS/OBS/capture hooks) before backend or worker init
        // to prevent driver-hook crashes while honoring explicit user overrides.
        let keep_flag = std::env::var("VISIGLOT_KEEP_VULKAN_IMPLICIT_LAYERS").ok();
        if app_lib::should_disable_vulkan_implicit_layers(
            std::env::var_os("VK_LOADER_LAYERS_DISABLE").as_deref(),
            keep_flag.as_deref(),
        ) {
            std::env::set_var("VK_LOADER_LAYERS_DISABLE", "~implicit~");
        }
    }
    app_lib::run();
}
