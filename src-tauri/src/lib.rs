pub mod commands;
pub mod config;
pub mod ocr;
pub mod screen;
pub mod speech;
pub mod subtitles;
pub mod translation;

use config::SettingsManager;
use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("ocr_subtitle_translator"));
            let settings_manager = Arc::new(SettingsManager::new(app_data_dir));
            app.manage(settings_manager);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::capture_full_screen,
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
