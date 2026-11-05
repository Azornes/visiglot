pub mod commands;
pub mod config;
pub mod ocr;
pub mod screen;
pub mod speech;
pub mod subtitles;
pub mod translation;

use config::SettingsManager;
use std::sync::Arc;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let _ = app.emit("trigger-global-capture", ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("ocr_subtitle_translator"));
            let settings_manager = Arc::new(SettingsManager::new(app_data_dir));
            app.manage(settings_manager.clone());

            let hotkey_str = {
                let settings = settings_manager.get();
                settings.ui.global_hotkey.clone()
            };

            // Register default or configured hotkey (e.g. "Control+Alt+x" or "Ctrl+Alt+X")
            if let Ok(shortcut) = hotkey_str.parse::<Shortcut>() {
                if let Err(e) = app.global_shortcut().register(shortcut) {
                    log::warn!("[Shortcut] Failed to register global shortcut '{}': {}", hotkey_str, e);
                } else {
                    log::info!("[Shortcut] Registered global shortcut: {}", hotkey_str);
                }
            } else if let Ok(fallback) = "Ctrl+Alt+X".parse::<Shortcut>() {
                let _ = app.global_shortcut().register(fallback);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::capture_full_screen,
            commands::start_interactive_snipping,
            commands::capture_and_ocr,
            commands::ocr_last_saved_area,
            commands::ocr_image_base64,
            commands::get_dynamic_ocr_engines,
            commands::reload_dynamic_ocr_engines,
            commands::toggle_dynamic_ocr_engine,
            commands::translate_text,
            commands::get_languages,
            commands::get_dynamic_translators,
            commands::reload_dynamic_translators,
            commands::load_subtitles,
            commands::check_progress,
            commands::load_progress,
            commands::save_progress,
            commands::export_subtitles,
            commands::translate_subtitle_chunk,
            commands::transcribe_audio,
            commands::list_video_subtitle_tracks,
            commands::extract_video_subtitles,
            commands::get_settings,
            commands::save_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
