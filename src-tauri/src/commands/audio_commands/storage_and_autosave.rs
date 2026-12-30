use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

use super::export_pipeline::{
    export_audio_blocking, export_video_blocking, fit_row_audio_to_slot_blocking,
};
use crate::{
    audio,
    audiocpp::AudioCppState,
    config::SettingsManager,
    project::{package, persistence},
    runtime_utils::strip_verbatim_path_prefix,
    subtitles::{
        FfmpegExtractor,
        models::{
            BatchDubbingRequest, DubbingAudioSegmentRange, DubbingPackageImport,
            DubbingProjectAssetReport, DubbingProjectDocument, ExportDubbedAudioRequest,
            ExportDubbedVideoRequest, GenerateDubbingRequest, MediaFileProbeResult, SubtitleEntry,
        },
    },
    tts::{
        dubbing::{
            DubPhaseUpdate, emit_dub_phase, generate_dubbing_batch, generate_dubbing_for_entry,
            generated_audio_dir,
        },
        postprocess::postprocess_generated_entry_with_options,
        segments::{split_audio_by_silence, split_audio_segments_ranges},
    },
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupOrphanedAudioResult {
    pub deleted_count: usize,
    pub freed_bytes: u64,
    pub remaining_count: usize,
}

#[tauri::command]
pub(crate) async fn generate_dubbing_audio(
    app: tauri::AppHandle,
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    request: GenerateDubbingRequest,
) -> Result<SubtitleEntry, String> {
    generate_dubbing_for_entry(
        &app,
        settings_manager.inner(),
        audiocpp_state.inner(),
        request.entry,
        request.settings,
    )
    .await
}

#[tauri::command]
pub(crate) async fn postprocess_generated_dub_audio(
    app: tauri::AppHandle,
    entry: SubtitleEntry,
    trim_audio_silence: Option<bool>,
) -> Result<SubtitleEntry, String> {
    let row = entry.index;
    emit_dub_phase(
        &app,
        DubPhaseUpdate {
            phase: "postprocessing",
            model: "postprocess",
            voice: entry.voice_name.as_deref(),
            backend: "postprocess",
            row: Some(row),
            message: "Converting and analyzing audio...",
            progress: Some(0.95),
            model_loaded: None,
            detail: None,
        },
    );
    let trim = trim_audio_silence.unwrap_or(false);
    let result = tokio::task::spawn_blocking(move || {
        postprocess_generated_entry_with_options(entry, trim).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?;

    if result.is_ok() {
        emit_dub_phase(
            &app,
            DubPhaseUpdate {
                phase: "completed",
                model: "postprocess",
                voice: None,
                backend: "postprocess",
                row: Some(row),
                message: "Postprocessing completed",
                progress: Some(1.0),
                model_loaded: None,
                detail: None,
            },
        );
    }
    result
}

#[tauri::command]
pub(crate) async fn generate_dubbing_audio_batch(
    app: tauri::AppHandle,
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    request: BatchDubbingRequest,
) -> Result<Vec<SubtitleEntry>, String> {
    generate_dubbing_batch(
        &app,
        settings_manager.inner(),
        request.entries,
        request.settings,
        request.silence_seconds.unwrap_or(3.0),
        request.min_silence_duration.unwrap_or(1.0),
    )
    .await
}

#[tauri::command]
pub(crate) fn split_dub_batch_audio_source(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    path: String,
    min_silence_duration: Option<f32>,
) -> Result<Vec<String>, String> {
    let audio_path = PathBuf::from(&path);
    if !audio_path.is_file() {
        return Err(format!("Batch audio file does not exist: {path}"));
    }
    let out_dir = generated_audio_dir(settings_manager.inner())?;
    split_audio_by_silence(&out_dir, &audio_path, min_silence_duration.unwrap_or(1.0))
        .map(|segs| {
            segs.into_iter()
                .map(|(p, _)| p.to_string_lossy().to_string())
                .collect()
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn split_dub_batch_audio_by_timestamps(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    path: String,
    segments: Vec<DubbingAudioSegmentRange>,
) -> Result<Vec<String>, String> {
    let audio_path = PathBuf::from(&path);
    if !audio_path.is_file() {
        return Err(format!("Batch audio file does not exist: {path}"));
    }
    let out_dir = generated_audio_dir(settings_manager.inner())?;
    let ranges: Vec<(f32, f32)> = segments
        .into_iter()
        .map(|s| (s.start_time, s.end_time))
        .collect();
    split_audio_segments_ranges(&out_dir, &audio_path, &ranges)
        .map(|segs| {
            segs.into_iter()
                .map(|(p, _)| p.to_string_lossy().to_string())
                .collect()
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn export_dubbed_audio(
    app: tauri::AppHandle,
    request: ExportDubbedAudioRequest,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || export_audio_blocking(Some(&app), request))
        .await
        .map_err(|error| format!("Audio export worker failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn probe_media_streams(path: String) -> Result<MediaFileProbeResult, String> {
    tokio::task::spawn_blocking(move || FfmpegExtractor::probe_media_streams(&path))
        .await
        .map_err(|error| format!("Media probe worker failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn detect_media_boundaries(
    path: String,
    noise_db: Option<f32>,
    min_silence_sec: Option<f32>,
    scene_threshold: Option<f32>,
) -> Result<crate::subtitles::ffmpeg::MediaBoundariesResult, String> {
    tokio::task::spawn_blocking(move || {
        FfmpegExtractor::detect_media_boundaries(
            &path,
            noise_db.unwrap_or(-35.0),
            min_silence_sec.unwrap_or(0.6),
            scene_threshold.unwrap_or(0.35),
        )
    })
    .await
    .map_err(|error| format!("Media boundary worker failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn export_dubbed_video(
    app: tauri::AppHandle,
    request: ExportDubbedVideoRequest,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || export_video_blocking(Some(&app), request))
        .await
        .map_err(|error| format!("Video export worker failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn fit_dub_row_audio_to_slot(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    entry: SubtitleEntry,
    max_speedup: Option<f32>,
) -> Result<SubtitleEntry, String> {
    let fallback_dir = generated_audio_dir(settings_manager.inner())?;
    tokio::task::spawn_blocking(move || {
        fit_row_audio_to_slot_blocking(entry, max_speedup, &fallback_dir)
    })
    .await
    .map_err(|error| format!("Row audio fit worker failed: {error}"))?
}

#[tauri::command]
pub(crate) async fn cleanup_orphaned_dub_audio(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    referenced_paths: Vec<String>,
) -> Result<CleanupOrphanedAudioResult, String> {
    let dir = generated_audio_dir(settings_manager.inner())?;
    tokio::task::spawn_blocking(move || cleanup_orphaned_audio_in_dir(&dir, &referenced_paths))
        .await
        .map_err(|error| format!("Orphaned audio cleanup failed: {error}"))?
}

#[tauri::command]
pub(crate) fn save_dubbing_project(
    path: String,
    document: DubbingProjectDocument,
) -> Result<(), String> {
    persistence::save_dubbing_project_to_path(Path::new(&path), &document)
}

#[tauri::command]
pub(crate) fn load_dubbing_project(path: String) -> Result<DubbingProjectDocument, String> {
    persistence::load_dubbing_project_from_path(Path::new(&path))
}

#[tauri::command]
pub(crate) fn dubbing_project_asset_report(
    document: DubbingProjectDocument,
) -> Result<DubbingProjectAssetReport, String> {
    persistence::build_dubbing_asset_report(&document)
}

#[tauri::command]
pub(crate) fn export_dubbing_package(
    path: String,
    document: DubbingProjectDocument,
) -> Result<(), String> {
    package::export_dubbing_package_to_path(&path, document)
}

#[tauri::command]
pub(crate) fn import_dubbing_package(path: String) -> Result<DubbingPackageImport, String> {
    package::import_dubbing_package_from_path(&path)
}

#[tauri::command]
pub(crate) fn read_dubbing_audio_data_url(path: String) -> Result<String, String> {
    const MAX_PREVIEW_BYTES: u64 = 100 * 1024 * 1024;
    audio::read_audio_file_data_url(
        &path,
        MAX_PREVIEW_BYTES,
        "audio/mpeg",
        "Audio path is empty",
    )
}

fn dubbing_autosave_path(settings_manager: &SettingsManager) -> PathBuf {
    settings_manager
        .app_data_dir()
        .join("dubbing_autosave.stdproj")
}

#[tauri::command]
pub(crate) fn save_dubbing_autosave(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    document: DubbingProjectDocument,
) -> Result<(), String> {
    let path = dubbing_autosave_path(settings_manager.inner());
    persistence::save_dubbing_project_to_path(&path, &document)
}

#[tauri::command]
pub(crate) fn load_dubbing_autosave(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
) -> Result<Option<DubbingProjectDocument>, String> {
    let path = dubbing_autosave_path(settings_manager.inner());
    if !path.is_file() {
        return Ok(None);
    }
    persistence::load_dubbing_project_from_path(&path).map(Some)
}

#[tauri::command]
pub(crate) fn clear_dubbing_autosave(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
) -> Result<(), String> {
    let path = dubbing_autosave_path(settings_manager.inner());
    if path.is_file() {
        std::fs::remove_file(&path)
            .map_err(|e| format!("Failed clearing dubbing autosave: {e}"))?;
    }
    let bak = path.with_extension("stdproj.bak");
    if bak.is_file() {
        let _ = std::fs::remove_file(&bak);
    }
    Ok(())
}

pub(super) fn normalize_audio_ref_key(path: &Path) -> String {
    let candidate = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let raw = candidate.to_string_lossy().replace('\\', "/");
    let stripped = strip_verbatim_path_prefix(&raw);
    if cfg!(windows) {
        stripped.to_ascii_lowercase()
    } else {
        stripped.to_string()
    }
}

pub(crate) fn cleanup_orphaned_audio_in_dir(
    dir: &Path,
    referenced_paths: &[String],
) -> Result<CleanupOrphanedAudioResult, String> {
    if !dir.is_dir() {
        return Ok(CleanupOrphanedAudioResult {
            deleted_count: 0,
            freed_bytes: 0,
            remaining_count: 0,
        });
    }

    let mut keep_keys = HashSet::with_capacity(referenced_paths.len());
    for raw in referenced_paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        keep_keys.insert(normalize_audio_ref_key(Path::new(trimmed)));
    }

    let mut deleted_count = 0usize;
    let mut freed_bytes = 0u64;
    let mut remaining_count = 0usize;

    let entries = std::fs::read_dir(dir).map_err(|error| error.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_audio = path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| {
                matches!(
                    ext.to_ascii_lowercase().as_str(),
                    "mp3" | "wav" | "flac" | "ogg" | "m4a"
                )
            });
        if !is_audio {
            continue;
        }

        let key = normalize_audio_ref_key(&path);
        if keep_keys.contains(&key) {
            remaining_count += 1;
            continue;
        }

        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        if std::fs::remove_file(&path).is_ok() {
            deleted_count += 1;
            freed_bytes += size;
        } else {
            remaining_count += 1;
        }
    }

    Ok(CleanupOrphanedAudioResult {
        deleted_count,
        freed_bytes,
        remaining_count,
    })
}
