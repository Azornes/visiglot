// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if app_lib::updater::splash::run_if_requested(&args) {
        return;
    }

    // Velopack install/update/uninstall hooks and silent startup auto-apply on Windows.
    app_lib::updater::startup_hooks();

    println!("[Visiglot::Main] Process started (+0ms)");

    #[cfg(target_os = "windows")]
    unsafe {
        // Crucial flags to eliminate all Windows WPAD (60s), Edge component update (20s) and background network delays
        // while preserving any caller-supplied flags (e.g. msedgedriver/tauri-driver --remote-debugging-port).
        let merged = app_lib::merge_webview2_browser_args(
            std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")
                .ok()
                .as_deref(),
        );
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", merged);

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
