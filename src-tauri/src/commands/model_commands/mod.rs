pub(crate) mod download;
pub(crate) mod downloader;
pub mod integrity;
mod status;
pub mod types;
#[cfg(test)]
mod tests;

use crate::config::SettingsManager;
use crate::ocr::tool_detection::{
    find_capture2text_exe, find_tesseract_exe, to_clean_abs_path,
};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, State};

pub use integrity::{
    compute_resume_offset, parse_content_range_total, resolve_part_path, sha256_file,
    verify_and_commit_part, verify_file_sha256,
};
pub use types::{
    canonical_engine_name, check_file_info, find_piper_exe, has_ppocrv6_det_in_config,
    normalize_ppocr_tier, parse_piper_voice_id, resolve_engine_models_dir, resolve_opus_pair,
    ModelDownloadProgress, ModelFileInfo, ModelStatus,
};

#[tauri::command]
pub async fn check_model_status(
    engine: String,
    model_id: String,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStatus, String> {
    status::check_model_status_impl(engine, model_id, settings_manager.inner())
}

#[tauri::command]
pub async fn download_model(
    engine: String,
    model_id: String,
    app_handle: AppHandle,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<ModelStatus, String> {
    download::download_model_impl(engine, model_id, app_handle, settings_manager.inner()).await
}

#[tauri::command]
pub async fn open_models_folder(
    engine: Option<String>,
    settings_manager: State<'_, Arc<SettingsManager>>,
) -> Result<String, String> {
    let app_settings = settings_manager.get();
    let dir = match engine.as_deref() {
        Some(e) if !e.trim().is_empty() => {
            let c_engine = canonical_engine_name(e);
            let base_dir = resolve_engine_models_dir(e, settings_manager.inner());
            let detected_exe = match c_engine {
                "tesseract" => find_tesseract_exe(&base_dir, Some(&app_settings), true),
                "capture2text" => find_capture2text_exe(&base_dir, Some(&app_settings), true),
                _ => None,
            };
            if let Some(exe) = detected_exe {
                exe.parent()
                    .filter(|p| !p.as_os_str().is_empty())
                    .map(to_clean_abs_path)
                    .unwrap_or(base_dir)
            } else {
                let custom_file = match c_engine {
                    "pp_doclayout" => app_settings.ocr.pp_doclayout_model_path.trim(),
                    "mirage" => app_settings.ocr.mirage_model_path.trim(),
                    "whistle" => app_settings.speech.whistle_model_path.trim(),
                    _ => "",
                };
                if !custom_file.is_empty() {
                    PathBuf::from(custom_file)
                        .parent()
                        .filter(|p| !p.as_os_str().is_empty())
                        .map(|p| p.to_path_buf())
                        .unwrap_or(base_dir)
                } else {
                    base_dir
                }
            }
        }
        _ => {
            let global = app_settings.global_models_dir.trim();
            if !global.is_empty() {
                PathBuf::from(global)
            } else {
                PathBuf::from("models")
            }
        }
    };

    crate::commands::reveal_path_in_explorer(&dir)?;

    Ok(dir.to_string_lossy().to_string())
}
