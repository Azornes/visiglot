use std::path::PathBuf;
use std::sync::Arc;

use crate::audiobooks::{
    export::{AudiobookExportCancel, export_audiobook_sync},
    models::{
        AudiobookCacheCleanupResult, AudiobookExportRequest, AudiobookExportResult,
        AudiobookGenerateAssetRequest, AudiobookGenerateAssetResult,
        AudiobookGenerateSegmentRequest, AudiobookImportOptions, AudiobookProject,
        AudiobookProjectSummary, AudiobookSegment, AudiobookSeriesRoster,
    },
    parser::{
        build_project_from_ocr_pdf, import_audiobook_file, parse_pasted_audiobook_text,
        render_pdf_pages_for_ocr,
    },
    persistence::{
        audiobooks_audio_dir, cleanup_project_cache, delete_library_project, delete_series_roster,
        import_cover_file, list_library_projects, list_series_rosters, load_project_from_library,
        load_project_from_path, read_cover_data_url, save_cover_bytes, save_project_to_library,
        save_project_to_path, save_series_roster,
    },
    synthesis::{annotate_segment_audio, generate_segment_audio},
};
use crate::audiocpp::AudioCppState;
use crate::config::SettingsManager;

#[tauri::command]
pub(crate) fn list_audiobook_projects(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
) -> Result<Vec<AudiobookProjectSummary>, String> {
    list_library_projects(settings_manager.inner())
}

#[tauri::command]
pub(crate) fn load_audiobook_project(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    project_id: String,
) -> Result<AudiobookProject, String> {
    load_project_from_library(settings_manager.inner(), &project_id)
}

#[tauri::command]
pub(crate) fn save_audiobook_project(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    mut project: AudiobookProject,
) -> Result<AudiobookProjectSummary, String> {
    save_project_to_library(settings_manager.inner(), &mut project)
}

#[tauri::command]
pub(crate) fn delete_audiobook_project(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    project_id: String,
    delete_audio_cache: Option<bool>,
) -> Result<(), String> {
    delete_library_project(
        settings_manager.inner(),
        &project_id,
        delete_audio_cache.unwrap_or(true),
    )
}

#[tauri::command]
pub(crate) async fn import_audiobook_source(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    path: String,
    options: Option<AudiobookImportOptions>,
) -> Result<AudiobookProject, String> {
    let opts = options.unwrap_or_default();
    let trimmed = path.trim().to_string();
    let source_path = PathBuf::from(&trimmed);
    let is_pdf = source_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));

    let import_res = import_audiobook_file(&source_path, &opts);
    let (mut project, cover_opt) = match import_res {
        Ok(pair) => pair,
        Err(pdf_err) if is_pdf && source_path.is_file() => {
            log::info!(
                "[Audiobooks][pdf] No text layer found ({pdf_err}); attempting OCR fallback via pdftoppm + configured OCR engine"
            );
            let temp_dir = tempfile::tempdir()
                .map_err(|e| format!("Cannot create temp dir for PDF OCR fallback: {e}"))?;
            let render_path = source_path.clone();
            let temp_root = temp_dir.path().to_path_buf();
            let pages = tokio::task::spawn_blocking(move || {
                render_pdf_pages_for_ocr(&render_path, &temp_root, 200)
            })
            .await
            .map_err(|e| e.to_string())?
            .map_err(|ocr_setup_err| format!("{pdf_err} ({ocr_setup_err})"))?;

            let app_settings = settings_manager.get();
            let ocr_lang = opts
                .language_override
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(app_settings.translation.source_language.as_str())
                .to_string();

            let mut page_texts = Vec::with_capacity(pages.len());
            for page_path in pages {
                let Ok(img_bytes) = tokio::fs::read(&page_path).await else {
                    continue;
                };
                match crate::ocr::OcrEngineManager::run_ocr_for_app(
                    Some(&app_settings),
                    &app_settings.ocr,
                    &img_bytes,
                    &ocr_lang,
                )
                .await
                {
                    Ok(text) if !text.trim().is_empty() => page_texts.push(text),
                    Ok(_) => {}
                    Err(err) => {
                        log::warn!(
                            "[Audiobooks][pdf-ocr] Page {} OCR failed: {err}",
                            page_path.display()
                        );
                    }
                }
            }

            let combined = page_texts.join("\n\n");
            let proj = build_project_from_ocr_pdf(&combined, &source_path, &opts)
                .map_err(|err| format!("{pdf_err} ({err})"))?;
            (proj, None)
        }
        Err(err) => return Err(err),
    };

    if let Some((bytes, ext)) = cover_opt
        && let Ok(saved_path) =
            save_cover_bytes(settings_manager.inner(), &project.id, &bytes, &ext)
    {
        project.metadata.cover_path = Some(saved_path);
    }
    save_project_to_library(settings_manager.inner(), &mut project)?;
    Ok(project)
}

#[tauri::command]
pub(crate) fn parse_audiobook_text(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    text: String,
    options: Option<AudiobookImportOptions>,
) -> Result<AudiobookProject, String> {
    let opts = options.unwrap_or_default();
    let mut project = parse_pasted_audiobook_text(&text, &opts)?;
    save_project_to_library(settings_manager.inner(), &mut project)?;
    Ok(project)
}

#[tauri::command]
pub(crate) fn save_audiobook_project_file(
    path: String,
    project: AudiobookProject,
) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if path.trim().is_empty() {
        return Err("Project file path is empty".to_string());
    }
    save_project_to_path(&target, &project)
}

#[tauri::command]
pub(crate) fn load_audiobook_project_file(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    path: String,
) -> Result<AudiobookProject, String> {
    let mut project = load_project_from_path(&PathBuf::from(path.trim()))?;
    save_project_to_library(settings_manager.inner(), &mut project)?;
    Ok(project)
}

#[tauri::command]
pub(crate) fn import_audiobook_cover(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    project_id: String,
    source_path: String,
) -> Result<String, String> {
    import_cover_file(
        settings_manager.inner(),
        &project_id,
        &PathBuf::from(source_path.trim()),
    )
}

#[tauri::command]
pub(crate) fn read_audiobook_cover_data_url(path: String) -> Result<String, String> {
    read_cover_data_url(&PathBuf::from(path.trim()))
}

#[tauri::command]
pub(crate) async fn generate_audiobook_audio_asset(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    request: AudiobookGenerateAssetRequest,
) -> Result<AudiobookGenerateAssetResult, String> {
    let prompt = request.prompt.trim().to_string();
    if prompt.is_empty() {
        return Err("Prompt is empty".to_string());
    }
    let kind_norm = request.kind.trim().to_ascii_lowercase();
    let model_id = if kind_norm == "music" || kind_norm == "bgm" {
        "stable-audio-3-small-music"
    } else {
        "stable-audio-3-small-sfx"
    };
    let duration = if request.duration_seconds.is_finite() {
        request.duration_seconds.clamp(1.0, 30.0)
    } else {
        5.0
    };

    let out_dir = audiobooks_audio_dir(settings_manager.inner(), &request.project_id)?;
    let out_path = out_dir.join(format!(
        "{}_{}.wav",
        if model_id.ends_with("music") {
            "bgm"
        } else {
            "sfx"
        },
        uuid::Uuid::new_v4().simple()
    ));

    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    let model_id_owned = model_id.to_string();
    let out_path_clone = out_path.clone();

    let actual_duration = tokio::task::spawn_blocking(move || {
        let speech_cfg = settings.get().speech;
        let use_gpu = speech_cfg.use_gpu;
        let backend_override = if use_gpu { None } else { Some("cpu") };
        let device_id = speech_cfg.gpu_device;

        let wav_bytes = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .generate_audio(
                &model_id_owned,
                &prompt,
                duration,
                crate::audiocpp::AudioCppGenOptions {
                    num_inference_steps: Some(8),
                    guidance_scale: Some(1.0),
                    backend_override,
                    device_id,
                },
            )?;

        std::fs::write(&out_path_clone, &wav_bytes)
            .map_err(|e| format!("Failed writing generated audio asset: {e}"))?;
        let probed = crate::audio::probe_duration(&out_path_clone).unwrap_or(duration);
        Ok::<f32, String>(probed)
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(AudiobookGenerateAssetResult {
        path: out_path.to_string_lossy().to_string(),
        duration_seconds: actual_duration,
        model_id: model_id.to_string(),
    })
}

#[tauri::command]
pub(crate) async fn generate_audiobook_segment_audio(
    app: tauri::AppHandle,
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    request: AudiobookGenerateSegmentRequest,
) -> Result<AudiobookSegment, String> {
    generate_segment_audio(
        &app,
        settings_manager.inner(),
        audiocpp_state.inner(),
        request,
    )
    .await
}

#[tauri::command]
pub(crate) async fn reanalyze_audiobook_segment_audio(
    mut segment: AudiobookSegment,
) -> Result<AudiobookSegment, String> {
    let Some(path_str) = segment.audio_file.clone() else {
        return Err("Segment has no audio file".to_string());
    };
    let path = PathBuf::from(path_str);
    if !path.is_file() {
        return Err("Audio file does not exist".to_string());
    }
    tokio::task::spawn_blocking(move || {
        annotate_segment_audio(&mut segment, &path);
        Ok(segment)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn export_audiobook(
    app: tauri::AppHandle,
    cancel_state: tauri::State<'_, AudiobookExportCancel>,
    request: AudiobookExportRequest,
) -> Result<AudiobookExportResult, String> {
    let cancel_flag = cancel_state.inner().clone();
    tokio::task::spawn_blocking(move || export_audiobook_sync(&app, &cancel_flag, request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn cancel_audiobook_export(
    cancel_state: tauri::State<'_, AudiobookExportCancel>,
) -> Result<(), String> {
    cancel_state.cancel();
    Ok(())
}

#[tauri::command]
pub(crate) fn cleanup_audiobook_cache(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    project: AudiobookProject,
) -> Result<AudiobookCacheCleanupResult, String> {
    cleanup_project_cache(settings_manager.inner(), &project)
}

#[tauri::command]
pub(crate) fn preview_audiobook_speech_text(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    text: String,
    clean_text_for_speech: bool,
    normalize_polish_text: bool,
    language: Option<String>,
    pronunciation_rules: Option<Vec<crate::config::settings::PronunciationRule>>,
) -> Result<String, String> {
    let mut rules = pronunciation_rules.unwrap_or_default();
    rules.extend(settings_manager.get().tts.pronunciation_rules);
    Ok(crate::tts::prompt::prepare_speech_text_with_rules(
        &text,
        clean_text_for_speech,
        normalize_polish_text,
        language.as_deref(),
        &rules,
    ))
}

#[tauri::command]
pub(crate) fn list_audiobook_series(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
) -> Result<Vec<AudiobookSeriesRoster>, String> {
    list_series_rosters(settings_manager.inner())
}

#[tauri::command]
pub(crate) fn save_audiobook_series(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    roster: AudiobookSeriesRoster,
) -> Result<AudiobookSeriesRoster, String> {
    save_series_roster(settings_manager.inner(), roster)
}

#[tauri::command]
pub(crate) fn delete_audiobook_series(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    series_id: String,
) -> Result<(), String> {
    delete_series_roster(settings_manager.inner(), &series_id)
}
