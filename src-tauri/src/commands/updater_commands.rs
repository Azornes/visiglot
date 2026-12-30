use std::sync::Arc;

use tauri::{AppHandle, State};

use crate::config::SettingsManager;
pub use crate::updater::{AppUpdateInfo, AppUpdateState};

#[tauri::command]
pub async fn check_app_update(
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<AppUpdateInfo, String> {
    crate::updater::check_app_update(&app_handle, Some(settings_manager.inner())).await
}

#[tauri::command]
pub async fn install_app_update(
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<bool, String> {
    crate::updater::install_app_update(&app_handle, Some(settings_manager.inner())).await
}

#[tauri::command]
pub fn get_app_update_state() -> AppUpdateState {
    crate::updater::get_state()
}

#[tauri::command]
pub async fn download_app_update(
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<AppUpdateState, String> {
    crate::updater::download_app_update(&app_handle, Some(settings_manager.inner())).await
}

#[tauri::command]
pub fn restart_to_apply_update(
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<bool, String> {
    crate::updater::restart_to_apply_update(&app_handle, Some(settings_manager.inner()))
}

#[tauri::command]
pub fn dismiss_app_update(
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
    version: String,
) -> Result<(), String> {
    crate::updater::dismiss_update(&app_handle, settings_manager.inner(), version)
}
