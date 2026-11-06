use crate::config::{AppSettings, SettingsManager};
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn get_settings(settings_state: State<'_, Arc<SettingsManager>>) -> AppSettings {
    settings_state.get()
}

#[tauri::command]
pub fn save_settings(
    app: tauri::AppHandle,
    settings: AppSettings,
    settings_state: State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    settings_state.save(settings.clone())?;
    crate::update_global_shortcuts(&app, &settings);
    Ok(())
}

#[tauri::command]
pub fn set_window_title(window: tauri::Window, title: String) -> Result<(), String> {
    window.set_title(&title).map_err(|e| e.to_string())
}
