use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};

use serde::Serialize;
use tauri::Emitter;

use crate::{
    audio,
    audiocpp::AudioCppState,
    config::SettingsManager,
    project::{package, persistence},
    runtime_utils::{background_command, strip_verbatim_path_prefix},
    subtitles::{
        FfmpegExtractor,
        models::{
            BatchDubbingRequest, DubExportFilterConfig, DubbingAudioSegmentRange,
            DubbingPackageImport, DubbingProjectAssetReport, DubbingProjectDocument,
            ExportDubbedAudioRequest, ExportDubbedVideoRequest, GenerateDubbingRequest,
            MediaFileProbeResult, SubtitleEntry,
        },
    },
    time_utils::{export_time_to_seconds, parse_timestamp_seconds},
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossFormerEnhanceResult {
    pub output_path: String,
    pub model_id: String,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MossFormerStemOutput {
    pub name: String,
    pub path: String,
}

fn transcode_file_to_pcm16_wav_bytes(
    path: &Path,
    sample_rate: u32,
    channels: u32,
) -> Result<Vec<u8>, String> {
    if !path.is_file() {
        return Err(format!("Audio file does not exist: {}", path.display()));
    }
    let output = background_command("ffmpeg")
        .args(["-y", "-v", "error", "-i"])
        .arg(path)
        .args([
            "-ac",
            &channels.to_string(),
            "-ar",
            &sample_rate.to_string(),
            "-c:a",
            "pcm_s16le",
            "-f",
            "wav",
            "pipe:1",
        ])
        .output()
        .map_err(|e| format!("Failed invoking ffmpeg to prepare audio: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "FFmpeg failed preparing WAV input: {}",
            stderr.trim()
        ));
    }
    Ok(output.stdout)
}

fn transcode_file_to_mono_pcm16_wav_bytes(
    path: &Path,
    sample_rate: u32,
) -> Result<Vec<u8>, String> {
    transcode_file_to_pcm16_wav_bytes(path, sample_rate, 1)
}

#[tauri::command]
pub(crate) async fn enhance_audio_with_mossformer2(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
    mode: String,
) -> Result<MossFormerEnhanceResult, String> {
    let trimmed = audio_path.trim().to_string();
    let src_path = PathBuf::from(&trimmed);
    let mode_norm = mode.trim().to_ascii_lowercase();
    let (model_id, sample_rate, suffix) = if mode_norm == "superres" || mode_norm == "sr" {
        ("mossformer2-sr-48k", 48_000_u32, "sr48k")
    } else {
        ("mossformer2-se-48k", 48_000_u32, "se48k")
    };
    let out_dir = settings_manager.app_data_dir().join("enhanced_audio");
    let stem_slug: String = src_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("sample")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(32)
        .collect();
    let out_path = out_dir.join(format!(
        "{}_{}_{}.wav",
        if stem_slug.is_empty() {
            "sample"
        } else {
            &stem_slug
        },
        suffix,
        uuid::Uuid::new_v4().simple()
    ));

    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    let out_path_clone = out_path.clone();

    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&out_dir)
            .map_err(|e| format!("Failed creating enhanced_audio directory: {e}"))?;
        let wav_bytes = transcode_file_to_mono_pcm16_wav_bytes(&src_path, sample_rate)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let enhanced = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .enhance_audio(
                model_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        std::fs::write(&out_path_clone, &enhanced)
            .map_err(|e| format!("Failed writing enhanced audio: {e}"))?;
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(MossFormerEnhanceResult {
        output_path: out_path.to_string_lossy().to_string(),
        model_id: model_id.to_string(),
        sample_rate,
    })
}

#[tauri::command]
pub(crate) async fn separate_speakers_with_mossformer2(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
) -> Result<Vec<MossFormerStemOutput>, String> {
    let trimmed = audio_path.trim().to_string();
    let src_path = PathBuf::from(&trimmed);
    let out_dir = settings_manager
        .app_data_dir()
        .join("separated_audio")
        .join(uuid::Uuid::new_v4().simple().to_string());

    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();

    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&out_dir)
            .map_err(|e| format!("Failed creating separated_audio directory: {e}"))?;
        let wav_bytes = transcode_file_to_mono_pcm16_wav_bytes(&src_path, 16_000)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let stems = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .separate_audio(
                "mossformer2-ss-16k",
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        let mut results = Vec::with_capacity(stems.len());
        for (idx, stem) in stems.into_iter().enumerate() {
            let safe_name: String = stem
                .name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .take(32)
                .collect();
            let base = if safe_name.is_empty() {
                format!("speaker_{}", idx + 1)
            } else {
                safe_name
            };
            let target = out_dir.join(format!("{base}.wav"));
            std::fs::write(&target, &stem.wav_bytes).map_err(|e| {
                format!("Failed writing separated stem '{}': {e}", target.display())
            })?;
            results.push(MossFormerStemOutput {
                name: base,
                path: target.to_string_lossy().to_string(),
            });
        }
        Ok::<Vec<MossFormerStemOutput>, String>(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Resolves sample rate & channel count expected by `audio.cpp` M&E separation models.
pub(crate) fn resolve_media_separator_spec(
    model_id: &str,
) -> Result<(&'static str, u32, u32), String> {
    match model_id.trim().to_ascii_lowercase().as_str() {
        "dbs-tiger-dnr" | "tiger" => Ok(("dbs-tiger-dnr", 44_100, 1)),
        "dbs-bsrnn-dnr" | "bsrnn" => Ok(("dbs-bsrnn-dnr", 44_100, 1)),
        "bs-roformer-ep368" | "bs-roformer" | "bs_roformer" => Ok(("bs-roformer-ep368", 44_100, 2)),
        "mel-band-roformer" | "mel_band_roformer" | "mel-roformer" => {
            Ok(("mel-band-roformer", 44_100, 2))
        }
        "dialogue-sidon2" | "sidon2" => Ok(("dialogue-sidon2", 24_000, 1)),
        other => Err(format!(
            "Unsupported M&E separation model '{other}'. Expected dbs-tiger-dnr, dbs-bsrnn-dnr, bs-roformer-ep368, mel-band-roformer, or dialogue-sidon2."
        )),
    }
}

const SEP_CHUNK_DURATION_SEC: f32 = 600.0;
const SEP_CHUNK_OVERLAP_SEC: f32 = 4.0;

fn split_pcm16_wav_into_chunks(
    src_path: &Path,
    sample_rate: u32,
    channels: u32,
    work_dir: &Path,
) -> Result<(Vec<PathBuf>, bool), String> {
    let duration = audio::probe_duration(src_path).unwrap_or(0.0);
    if duration <= SEP_CHUNK_DURATION_SEC + 5.0 {
        return Ok((Vec::new(), false));
    }
    let mut chunks = Vec::new();
    let step = (SEP_CHUNK_DURATION_SEC - SEP_CHUNK_OVERLAP_SEC).max(60.0);
    let mut start = 0.0_f32;
    let mut idx = 0usize;
    while start < duration {
        let len = (SEP_CHUNK_DURATION_SEC).min((duration - start).max(1.0));
        let out_wav = work_dir.join(format!("chunk_{idx:04}.wav"));
        let status = background_command("ffmpeg")
            .args([
                "-y",
                "-v",
                "error",
                "-ss",
                &format!("{start:.3}"),
                "-t",
                &format!("{len:.3}"),
                "-i",
            ])
            .arg(src_path)
            .args([
                "-ac",
                &channels.to_string(),
                "-ar",
                &sample_rate.to_string(),
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&out_wav)
            .status()
            .map_err(|e| format!("FFmpeg chunk split error: {e}"))?;
        if !status.success() {
            return Err(format!("FFmpeg failed splitting chunk #{idx}"));
        }
        chunks.push(out_wav);
        start += step;
        idx += 1;
        if start + 1.0 >= duration {
            break;
        }
    }
    Ok((chunks, true))
}

fn concat_stem_wavs_with_crossfade(
    parts: &[PathBuf],
    output: &Path,
    overlap_sec: f32,
) -> Result<(), String> {
    if parts.len() == 1 {
        std::fs::copy(&parts[0], output).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut cmd = background_command("ffmpeg");
    cmd.args(["-y", "-v", "error"]);
    for p in parts {
        cmd.arg("-i").arg(p);
    }
    let mut filter = String::new();
    let mut prev = "[0:a]".to_string();
    for i in 1..parts.len() {
        let next_lbl = if i + 1 == parts.len() {
            "[out]".to_string()
        } else {
            format!("[m{i}]")
        };
        if !filter.is_empty() {
            filter.push(';');
        }
        filter.push_str(&format!(
            "{prev}[{i}:a]acrossfade=d={overlap_sec:.2}:c1=tri:c2=tri{next_lbl}"
        ));
        prev = next_lbl;
    }
    cmd.args([
        "-filter_complex",
        &filter,
        "-map",
        "[out]",
        "-c:a",
        "pcm_s16le",
    ])
    .arg(output);
    let out = cmd
        .output()
        .map_err(|e| format!("FFmpeg stem stitch error: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "FFmpeg failed stitching separated stems: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(())
}

/// Shared blocking helper for M&E stem separation (automatically chunks >10 min media).
pub(crate) fn run_separate_media_stems_blocking(
    settings_manager: &SettingsManager,
    audiocpp_state: &AudioCppState,
    audio_path: &str,
    model_id: &str,
) -> Result<Vec<MossFormerStemOutput>, String> {
    let (resolved_id, sample_rate, channels) = resolve_media_separator_spec(model_id)?;
    let src_path = PathBuf::from(audio_path.trim());
    if !src_path.is_file() {
        return Err(format!("Audio file does not exist: {}", src_path.display()));
    }
    let out_dir = settings_manager
        .app_data_dir()
        .join("separated_audio")
        .join(format!("{}_{}", resolved_id, uuid::Uuid::new_v4().simple()));
    std::fs::create_dir_all(&out_dir)
        .map_err(|e| format!("Failed creating separated_audio directory: {e}"))?;

    let speech_cfg = settings_manager.get().speech;
    let backend_override = if speech_cfg.use_gpu {
        None
    } else {
        Some("cpu")
    };
    let work_dir = tempfile::tempdir().map_err(|e| format!("Temp dir error: {e}"))?;
    let (chunk_paths, is_chunked) =
        split_pcm16_wav_into_chunks(&src_path, sample_rate, channels, work_dir.path())?;

    if !is_chunked {
        let wav_bytes = transcode_file_to_pcm16_wav_bytes(&src_path, sample_rate, channels)?;
        let stems = audiocpp_state
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .separate_audio(
                resolved_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        let mut results = Vec::with_capacity(stems.len());
        for (idx, stem) in stems.into_iter().enumerate() {
            let safe_name: String = stem
                .name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .take(32)
                .collect();
            let base = if safe_name.is_empty() {
                format!("stem_{}", idx + 1)
            } else {
                safe_name
            };
            let target = out_dir.join(format!("{base}.wav"));
            std::fs::write(&target, &stem.wav_bytes).map_err(|e| {
                format!("Failed writing separated stem '{}': {e}", target.display())
            })?;
            results.push(MossFormerStemOutput {
                name: base,
                path: target.to_string_lossy().to_string(),
            });
        }
        return Ok(results);
    }

    let mut by_stem: std::collections::BTreeMap<String, Vec<PathBuf>> =
        std::collections::BTreeMap::new();
    for (c_idx, chunk_path) in chunk_paths.iter().enumerate() {
        let wav_bytes = std::fs::read(chunk_path).map_err(|e| e.to_string())?;
        let stems = audiocpp_state
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .separate_audio(
                resolved_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        for (s_idx, stem) in stems.into_iter().enumerate() {
            let safe_name: String = stem
                .name
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .take(32)
                .collect();
            let base = if safe_name.is_empty() {
                format!("stem_{}", s_idx + 1)
            } else {
                safe_name
            };
            let part_path = work_dir.path().join(format!("{base}_part_{c_idx:04}.wav"));
            std::fs::write(&part_path, &stem.wav_bytes).map_err(|e| e.to_string())?;
            by_stem.entry(base).or_default().push(part_path);
        }
    }

    let mut results = Vec::with_capacity(by_stem.len());
    for (base, parts) in by_stem {
        let target = out_dir.join(format!("{base}.wav"));
        concat_stem_wavs_with_crossfade(&parts, &target, SEP_CHUNK_OVERLAP_SEC)?;
        results.push(MossFormerStemOutput {
            name: base,
            path: target.to_string_lossy().to_string(),
        });
    }
    Ok(results)
}

/// Separates video/audio soundtrack into Music/SFX/Speech or Vocals/Accompaniment stems via `audio.cpp`.
#[tauri::command]
pub(crate) async fn separate_media_stems_audiocpp(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
    model_id: String,
) -> Result<Vec<MossFormerStemOutput>, String> {
    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    tokio::task::spawn_blocking(move || {
        run_separate_media_stems_blocking(&settings, &ac, &audio_path, &model_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Restores compressed or band-limited stereo audio to 48 kHz using `Overtone` via `audio.cpp`.
#[tauri::command]
pub(crate) async fn enhance_audio_with_overtone(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    audio_path: String,
    variant: Option<String>,
) -> Result<MossFormerEnhanceResult, String> {
    let src_path = PathBuf::from(audio_path.trim());
    let model_id = match variant
        .as_deref()
        .unwrap_or("base")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "small" | "overtone-small" => "overtone-small",
        _ => "overtone-base",
    };
    let out_dir = settings_manager.app_data_dir().join("enhanced_audio");
    let out_path = out_dir.join(format!(
        "{}_{}.wav",
        model_id,
        uuid::Uuid::new_v4().simple()
    ));
    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();
    let out_path_clone = out_path.clone();
    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
        let wav_bytes = transcode_file_to_pcm16_wav_bytes(&src_path, 48_000, 2)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let enhanced = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?
            .enhance_audio(
                model_id,
                &wav_bytes,
                backend_override,
                speech_cfg.gpu_device,
            )?;
        std::fs::write(&out_path_clone, &enhanced).map_err(|e| e.to_string())?;
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(MossFormerEnhanceResult {
        output_path: out_path.to_string_lossy().to_string(),
        model_id: model_id.to_string(),
        sample_rate: 48_000,
    })
}

pub const RECOMMENDED_AUDIOCPP_VERSION: &str = "0.9.9";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCppVersionInfo {
    pub installed: bool,
    pub binary_path: Option<String>,
    pub version: Option<String>,
    pub recommended_version: String,
    pub outdated: bool,
}

#[tauri::command]
pub(crate) async fn get_audiocpp_version(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
) -> Result<AudioCppVersionInfo, String> {
    let app_data = settings_manager.app_data_dir().to_path_buf();
    tokio::task::spawn_blocking(move || {
        let Ok(bin) = crate::audiocpp::process::find_audiocpp_binary_with_app_data(Some(&app_data))
        else {
            return Ok(AudioCppVersionInfo {
                installed: false,
                binary_path: None,
                version: None,
                recommended_version: RECOMMENDED_AUDIOCPP_VERSION.to_string(),
                outdated: false,
            });
        };
        let output = background_command(bin.to_string_lossy().as_ref())
            .arg("--version")
            .output();
        let version = output.ok().and_then(|o| {
            let text = String::from_utf8_lossy(&o.stdout);
            text.split_whitespace()
                .find(|tok| {
                    tok.trim_start_matches('v')
                        .chars()
                        .next()
                        .is_some_and(|c| c.is_ascii_digit())
                })
                .map(|tok| tok.trim_start_matches('v').to_string())
        });
        let outdated = version
            .as_deref()
            .is_some_and(|v| v != RECOMMENDED_AUDIOCPP_VERSION);
        Ok(AudioCppVersionInfo {
            installed: true,
            binary_path: Some(bin.to_string_lossy().to_string()),
            version,
            recommended_version: RECOMMENDED_AUDIOCPP_VERSION.to_string(),
            outdated,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSpectrumResult {
    pub path: String,
    pub frames: usize,
    pub bins: usize,
    pub data: Vec<u8>,
}

/// Computes quantized `0..=255` spectrogram frames (`frames * bins`) using pure-Rust `rustfft`.
#[tauri::command]
pub(crate) async fn get_audio_spectrum_frames(
    path: String,
    frames: Option<usize>,
    bins: Option<usize>,
) -> Result<AudioSpectrumResult, String> {
    let target_frames = frames.unwrap_or(64).clamp(16, 160);
    let target_bins = bins.unwrap_or(32).clamp(16, 64);
    let p_clone = path.clone();
    tokio::task::spawn_blocking(move || {
        use rustfft::{FftPlanner, num_complex::Complex};
        let src = PathBuf::from(p_clone.trim());
        let bytes = std::fs::read(&src).map_err(|e| format!("Failed reading audio: {e}"))?;
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("");
        let mut cache = crate::speech::transcribe_worker::ResamplerCache::default();
        let samples = crate::speech::audio_decode::decode_audio_owned_bytes_to_mono_pcm_cached(
            bytes, ext, 16_000, &mut cache,
        )?;
        let fft_len = 512usize;
        let half = fft_len / 2;
        if samples.len() < fft_len {
            return Ok(AudioSpectrumResult {
                path: p_clone,
                frames: target_frames,
                bins: target_bins,
                data: vec![0; target_frames * target_bins],
            });
        }
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(fft_len);
        let mut raw = vec![0.0_f32; target_frames * target_bins];
        let mut global_max = 1e-6_f32;
        let max_start = samples.len() - fft_len;

        for f in 0..target_frames {
            let start = if target_frames > 1 {
                (f * max_start) / (target_frames - 1)
            } else {
                0
            };
            let mut buf: Vec<Complex<f32>> = (0..fft_len)
                .map(|i| {
                    let t = i as f32 / (fft_len - 1) as f32;
                    let w = 0.5 - 0.5 * (2.0 * std::f32::consts::PI * t).cos();
                    Complex {
                        re: samples[start + i] * w,
                        im: 0.0,
                    }
                })
                .collect();
            fft.process(&mut buf);
            for b in 0..target_bins {
                let lo = (b * half) / target_bins;
                let hi = (((b + 1) * half) / target_bins).max(lo + 1).min(half);
                let mut mag = 0.0_f32;
                for c in &buf[lo..hi] {
                    mag += (c.re * c.re + c.im * c.im).sqrt();
                }
                let db = (1.0 + mag / ((hi - lo) as f32)).ln();
                if db > global_max {
                    global_max = db;
                }
                raw[f * target_bins + b] = db;
            }
        }

        let data: Vec<u8> = raw
            .into_iter()
            .map(|v| ((v / global_max) * 255.0).round().clamp(0.0, 255.0) as u8)
            .collect();
        Ok(AudioSpectrumResult {
            path: p_clone,
            frames: target_frames,
            bins: target_bins,
            data,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeakerSimilarityResult {
    pub model_id: String,
    pub cosine_similarity: f32,
    pub similarity_pct: u32,
    pub embedding_dim: usize,
}

/// Computes safe cosine similarity in `[-1.0, 1.0]` between two speaker embeddings.
pub(crate) fn cosine_similarity_f32(a: &[f32], b: &[f32]) -> Result<f32, String> {
    if a.is_empty() || a.len() != b.len() {
        return Err(format!(
            "Speaker embedding dimension mismatch: {} vs {}",
            a.len(),
            b.len()
        ));
    }
    let mut dot = 0.0_f64;
    let mut na = 0.0_f64;
    let mut nb = 0.0_f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        if !x.is_finite() || !y.is_finite() {
            continue;
        }
        dot += (x as f64) * (y as f64);
        na += (x as f64) * (x as f64);
        nb += (y as f64) * (y as f64);
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom <= 1e-12 {
        return Ok(0.0);
    }
    Ok((dot / denom).clamp(-1.0, 1.0) as f32)
}

/// Computes timbre similarity between a reference voice clip and a synthesized clip
/// using `WeSpeaker ResNet34-LM` or `ReDimNet2+ LMFT` via `audio.cpp` (`/v1/tasks/run`).
#[tauri::command]
pub(crate) async fn compute_speaker_similarity_audiocpp(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    audiocpp_state: tauri::State<'_, AudioCppState>,
    reference_path: String,
    candidate_path: String,
    model_id: Option<String>,
) -> Result<SpeakerSimilarityResult, String> {
    let resolved_model = match model_id
        .as_deref()
        .unwrap_or("wespeaker-resnet34-lm")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "redimnet2-plus-lmft" | "redimnet" => "redimnet2-plus-lmft",
        _ => "wespeaker-resnet34-lm",
    };
    let ref_path = PathBuf::from(reference_path.trim());
    let cand_path = PathBuf::from(candidate_path.trim());
    let ac = audiocpp_state.inner().clone();
    let settings = settings_manager.inner().clone();

    tokio::task::spawn_blocking(move || {
        // Trim to 30 s mono 16 kHz PCM16 as required by audio.cpp speaker encoders.
        let ref_wav = transcode_file_to_mono_pcm16_wav_bytes(&ref_path, 16_000)?;
        let cand_wav = transcode_file_to_mono_pcm16_wav_bytes(&cand_path, 16_000)?;
        let speech_cfg = settings.get().speech;
        let backend_override = if speech_cfg.use_gpu {
            None
        } else {
            Some("cpu")
        };
        let mut guard = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?;
        let emb_a = guard.speaker_embedding(
            resolved_model,
            &ref_wav,
            backend_override,
            speech_cfg.gpu_device,
        )?;
        let emb_b = guard.speaker_embedding(
            resolved_model,
            &cand_wav,
            backend_override,
            speech_cfg.gpu_device,
        )?;
        let cos = cosine_similarity_f32(&emb_a, &emb_b)?;
        let pct = (cos.clamp(0.0, 1.0) * 100.0).round() as u32;
        Ok(SpeakerSimilarityResult {
            model_id: resolved_model.to_string(),
            cosine_similarity: cos,
            similarity_pct: pct,
            embedding_dim: emb_a.len(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Gracefully stops the active `audio.cpp` worker process so the next request spawns a fresh
/// process with clean VRAM (used for cyclic restarts during long audiobook/dubbing batches).
#[tauri::command]
pub(crate) async fn restart_audiocpp_server(
    audiocpp_state: tauri::State<'_, AudioCppState>,
) -> Result<bool, String> {
    let ac = audiocpp_state.inner().clone();
    tokio::task::spawn_blocking(move || {
        let mut guard = ac
            .lock()
            .map_err(|_| "audio.cpp mutex poisoned".to_string())?;
        Ok::<bool, String>(guard.stop())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CenterChannelExtractResult {
    pub output_path: String,
    pub channels: u32,
    pub layout: String,
}

#[tauri::command]
pub(crate) async fn extract_surround_center_channel(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    media_path: String,
    audio_stream_index: Option<usize>,
) -> Result<CenterChannelExtractResult, String> {
    let trimmed = media_path.trim().to_string();
    let src_path = PathBuf::from(&trimmed);
    let out_dir = settings_manager.app_data_dir().join("extracted_dialogue");

    tokio::task::spawn_blocking(move || {
        if !src_path.is_file() {
            return Err(format!("Media file does not exist: {}", src_path.display()));
        }
        let probe = FfmpegExtractor::probe_media_streams(&trimmed)?;
        let audio_streams: Vec<_> = probe
            .streams
            .iter()
            .filter(|s| s.codec_type.eq_ignore_ascii_case("audio") && s.channels.unwrap_or(0) >= 3)
            .collect();
        let chosen = if let Some(idx) = audio_stream_index {
            probe
                .streams
                .iter()
                .find(|s| {
                    s.stream_index == idx
                        && s.codec_type.eq_ignore_ascii_case("audio")
                        && s.channels.unwrap_or(0) >= 3
                })
                .ok_or_else(|| {
                    "Selected audio stream does not have a surround center (FC) channel".to_string()
                })?
        } else {
            audio_streams.first().copied().ok_or_else(|| {
                "No surround (3+ channel) audio stream found in media file".to_string()
            })?
        };
        let channels = chosen.channels.unwrap_or(6);
        let layout = chosen
            .channel_layout
            .clone()
            .unwrap_or_else(|| format!("{channels}ch"));

        std::fs::create_dir_all(&out_dir)
            .map_err(|e| format!("Failed creating extracted_dialogue directory: {e}"))?;
        let slug: String = src_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("media")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(32)
            .collect();
        let out_path = out_dir.join(format!(
            "{}_fc_{}.wav",
            if slug.is_empty() { "media" } else { &slug },
            uuid::Uuid::new_v4().simple()
        ));
        let map_arg = format!("0:{}", chosen.stream_index);
        let output = background_command("ffmpeg")
            .args(["-y", "-v", "error", "-i"])
            .arg(&src_path)
            .args([
                "-map",
                &map_arg,
                "-af",
                "pan=mono|c0=FC",
                "-ac",
                "1",
                "-c:a",
                "pcm_s16le",
            ])
            .arg(&out_path)
            .output()
            .map_err(|e| format!("Failed invoking ffmpeg for center-channel extraction: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "FFmpeg center-channel extraction failed: {}",
                stderr.trim()
            ));
        }
        Ok(CenterChannelExtractResult {
            output_path: out_path.to_string_lossy().to_string(),
            channels,
            layout,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn export_dubbing_audacity_zip(
    path: String,
    entries: Vec<SubtitleEntry>,
    title: Option<String>,
    sample_rate: Option<u32>,
) -> Result<crate::audiobooks::models::AudiobookExportResult, String> {
    tokio::task::spawn_blocking(move || {
        validate_audio_export_path(&path)?;
        ensure_export_parent_dir(&path)?;
        let sr = sample_rate.unwrap_or(24_000).clamp(16_000, 48_000);
        let temp_dir = tempfile::tempdir()
            .map_err(|e| format!("Failed creating temp dir for Audacity export: {e}"))?;
        let mut clips = Vec::new();
        let mut total_duration_ms = 0_u64;

        for (idx, entry) in entries.iter().enumerate() {
            let Some(audio_file) = entry
                .audio_file
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
            else {
                continue;
            };
            let src = Path::new(audio_file);
            if !src.is_file() {
                continue;
            }
            let wav_bytes = transcode_file_to_mono_pcm16_wav_bytes(src, sr)?;
            let wav_path = temp_dir.path().join(format!("clip_{idx:05}.wav"));
            std::fs::write(&wav_path, &wav_bytes)
                .map_err(|e| format!("Failed writing temp clip WAV: {e}"))?;
            let start_ms = (export_time_to_seconds(&entry.start_time) * 1000.0)
                .max(0.0)
                .round() as u64;
            let duration_ms = audio::wav_duration_ms(&wav_bytes).max(
                ((export_time_to_seconds(&entry.end_time)
                    - export_time_to_seconds(&entry.start_time))
                    * 1000.0)
                    .max(0.0)
                    .round() as u64,
            );
            total_duration_ms = total_duration_ms.max(start_ms + duration_ms);
            let speaker = entry
                .speaker
                .as_deref()
                .or(entry.voice_name.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("Speaker")
                .to_string();
            let label_text = if !entry.translated_text.trim().is_empty() {
                entry.translated_text.trim().to_string()
            } else {
                entry.original_text.trim().to_string()
            };
            clips.push(crate::audiobooks::audacity_export::AudacityClipSpec {
                speaker,
                wav_path,
                start_ms,
                duration_ms,
                label_text,
            });
        }

        if clips.is_empty() {
            return Err("No dubbed audio clips available to export to Audacity ZIP".to_string());
        }
        let seg_count = clips.len();
        let project_title = title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Visiglot Dubbing");
        let chapter = crate::audiobooks::audacity_export::AudacityChapterLabel {
            title: project_title.to_string(),
            start_ms: 0,
            end_ms: total_duration_ms,
        };
        crate::audiobooks::audacity_export::export_audacity_multitrack_zip(
            crate::audiobooks::audacity_export::AudacityExportParams {
                title: project_title,
                clips,
                chapters: vec![chapter],
                sample_rate: sr,
                channels: 1,
                total_duration_ms,
                output_path: Path::new(&path),
                total_segments: seg_count,
            },
            |_, _, _, _, _| {},
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn get_audio_waveform_peaks(
    settings_manager: tauri::State<'_, Arc<SettingsManager>>,
    path: String,
    buckets: Option<usize>,
) -> Result<crate::audio::peaks::WaveformPeaksResult, String> {
    let target = PathBuf::from(path.trim());
    let cache_dir = settings_manager.app_data_dir().join("waveform_peaks");
    let count = buckets.unwrap_or(96);
    tokio::task::spawn_blocking(move || {
        crate::audio::peaks::compute_or_load_waveform_peaks(&target, count, Some(&cache_dir))
    })
    .await
    .map_err(|e| e.to_string())?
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

pub(crate) struct AudioExportClip {
    pub audio_path: PathBuf,
    pub start: f32,
    pub slot_duration: f32,
    pub audio_duration: f32,
}

#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct AudioExportFilterOptions {
    pub target_lufs: Option<f32>,
    pub max_speedup: Option<f32>,
    pub normalize_per_clip: bool,
    pub clip_fade_ms: u32,
}

pub(crate) fn collect_export_clips(
    entries: &[SubtitleEntry],
    total_duration: f32,
    smart_placement: bool,
) -> Result<Vec<AudioExportClip>, String> {
    let mut clips = Vec::new();
    for (idx, entry) in entries.iter().enumerate() {
        let Some(audio_file) = entry
            .audio_file
            .as_deref()
            .filter(|path| !path.trim().is_empty())
        else {
            continue;
        };
        let audio_path = PathBuf::from(audio_file);
        if !audio_path.exists() {
            log::warn!(
                "Skipping missing audio during export: {}",
                audio_path.display()
            );
            continue;
        }

        let start = export_time_to_seconds(&entry.start_time);
        let end = export_time_to_seconds(&entry.end_time);
        let next_dubbed_start = entries
            .iter()
            .skip(idx + 1)
            .find(|next| {
                next.audio_file
                    .as_deref()
                    .map(str::trim)
                    .is_some_and(|p| !p.is_empty() && Path::new(p).exists())
            })
            .map(|next| export_time_to_seconds(&next.start_time));
        let slot_end = if smart_placement {
            match next_dubbed_start {
                Some(ns) if ns > end => ns,
                Some(_) => end,
                None => total_duration.max(end),
            }
        } else {
            end
        }
        .min(total_duration);
        let slot_duration = (slot_end - start).max(0.0);
        if slot_duration <= 0.05 {
            continue;
        }

        let audio_duration = match entry
            .audio_duration
            .filter(|duration| duration.is_finite() && *duration > 0.05)
        {
            Some(duration) => duration,
            None => audio::probe_duration(&audio_path).map_err(|error| error.to_string())?,
        };
        if audio_duration <= 0.05 {
            continue;
        }

        clips.push(AudioExportClip {
            audio_path,
            start,
            slot_duration,
            audio_duration,
        });
    }
    Ok(clips)
}

pub(crate) fn audio_codec_args_for_path(path: &str) -> (&'static str, Option<&'static str>) {
    match Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("wav") => ("pcm_s16le", None),
        Some("flac") => ("flac", None),
        _ => ("libmp3lame", Some("192k")),
    }
}

pub(crate) fn validate_audio_export_path(path: &str) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("Audio export path cannot be empty".to_string());
    }
    if cfg!(windows) && path.encode_utf16().count() >= 240 {
        return Err(
            "Audio export path is too long for Windows (error 206). Choose a shorter file name or folder."
                .to_string(),
        );
    }
    Ok(())
}

pub(crate) fn validate_export_target_lufs(target_lufs: f32) -> Result<f32, String> {
    if !target_lufs.is_finite() || !(-30.0..=-8.0).contains(&target_lufs) {
        return Err("Export loudness target must be between -30 and -8 LUFS".to_string());
    }
    Ok(target_lufs)
}

pub(crate) fn validate_optional_max_speedup(
    max_speedup: Option<f32>,
) -> Result<Option<f32>, String> {
    let Some(value) = max_speedup else {
        return Ok(None);
    };
    if !value.is_finite() || value < 1.0 {
        return Err("Max speedup must be at least 1.0".to_string());
    }
    Ok(Some(value))
}

fn append_audio_codec_and_output(command: &mut std::process::Command, output_path: &Path) {
    let output_str = output_path.to_string_lossy();
    let (codec, bitrate) = audio_codec_args_for_path(&output_str);
    command.arg("-c:a").arg(codec);
    if let Some(bitrate) = bitrate {
        command.arg("-b:a").arg(bitrate);
    }
    command.arg(output_path);
}

fn ensure_export_parent_dir(path: &str) -> Result<(), String> {
    if let Some(parent) = Path::new(path).parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn max_subtitle_end_seconds(entries: &[SubtitleEntry]) -> f32 {
    entries
        .iter()
        .map(|item| export_time_to_seconds(&item.end_time))
        .fold(0.0_f32, f32::max)
}

#[allow(dead_code)]
struct PreparedDubExport {
    total_duration: f32,
    filter: String,
}

#[allow(dead_code)]
fn prepare_dub_export_job(
    output_path: &str,
    entries: &[SubtitleEntry],
    extra_min_duration: Option<f32>,
    empty_duration_error: &str,
    config: &DubExportFilterConfig,
) -> Result<PreparedDubExport, String> {
    let sub_duration = max_subtitle_end_seconds(entries);
    let total_duration = extra_min_duration.map_or(sub_duration, |d| d.max(sub_duration));
    if total_duration <= 0.0 {
        return Err(empty_duration_error.to_string());
    }
    ensure_export_parent_dir(output_path)?;
    let filter = prepare_dub_export_filter(entries, total_duration, config)?;
    Ok(PreparedDubExport {
        total_duration,
        filter,
    })
}

#[allow(dead_code)]
fn prepare_dub_export_filter(
    entries: &[SubtitleEntry],
    total_duration: f32,
    config: &DubExportFilterConfig,
) -> Result<String, String> {
    let clips = collect_export_clips(entries, total_duration, config.smart_placement)?;
    let target_lufs = if config.normalize_loudness {
        Some(validate_export_target_lufs(config.target_lufs)?)
    } else {
        None
    };
    let max_speedup = validate_optional_max_speedup(config.max_speedup)?;
    let filter_options = AudioExportFilterOptions {
        target_lufs,
        max_speedup,
        normalize_per_clip: config.normalize_per_clip,
        clip_fade_ms: config.clip_fade_ms.min(200),
    };
    Ok(build_audio_export_filter_with_config(
        &clips,
        total_duration,
        filter_options,
    ))
}

fn write_temp_filter_script(
    file_name: &str,
    contents: &str,
) -> Result<(tempfile::TempDir, PathBuf), String> {
    let temp = tempfile::tempdir().map_err(|error| error.to_string())?;
    let filter_path = temp.path().join(file_name);
    std::fs::write(&filter_path, contents).map_err(|error| error.to_string())?;
    Ok((temp, filter_path))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DubExportProgressEvent {
    pub phase: String,
    pub current: usize,
    pub total: usize,
    pub percent: u8,
}

fn emit_dub_export_progress(
    app: Option<&tauri::AppHandle>,
    phase: &str,
    current: usize,
    total: usize,
    percent: u8,
) {
    let Some(app_handle) = app else {
        return;
    };
    let _ = app_handle.emit(
        "dub-export-progress",
        DubExportProgressEvent {
            phase: phase.to_string(),
            current,
            total,
            percent: percent.min(100),
        },
    );
}

fn format_compact_ffmpeg_stderr(raw_stderr: &str) -> String {
    let compact_lines: Vec<&str> = raw_stderr
        .lines()
        .map(str::trim)
        .filter(|line| {
            !line.is_empty()
                && !line.starts_with("ffmpeg version ")
                && !line.starts_with("built with ")
                && !line.starts_with("configuration:")
                && !line.starts_with("lib")
        })
        .collect();
    if compact_lines.is_empty() {
        raw_stderr.trim().to_string()
    } else {
        compact_lines.join(" | ")
    }
}

fn run_ffmpeg_export_command(
    command: &mut std::process::Command,
    failure_prefix: &str,
) -> Result<(), String> {
    let output = command.output().map_err(|error| {
        if error.raw_os_error() == Some(206) {
            "FFmpeg could not start because the export command is too long for Windows (error 206)."
                .to_string()
        } else {
            error.to_string()
        }
    })?;
    if !output.status.success() {
        let raw_stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "{failure_prefix}: {}",
            format_compact_ffmpeg_stderr(&raw_stderr)
        ));
    }
    Ok(())
}

fn run_ffmpeg_with_pcm_pipe_and_progress(
    command: &mut std::process::Command,
    mix: &audio::parallel_export::PreparedDubMix,
    failure_prefix: &str,
    total_duration_sec: f32,
    app: Option<&tauri::AppHandle>,
) -> Result<(), String> {
    run_ffmpeg_with_optional_pcm_pipe_and_progress(
        command,
        Some(mix),
        failure_prefix,
        total_duration_sec,
        app,
    )
}

fn run_ffmpeg_with_optional_pcm_pipe_and_progress(
    command: &mut std::process::Command,
    mix: Option<&audio::parallel_export::PreparedDubMix>,
    failure_prefix: &str,
    total_duration_sec: f32,
    app: Option<&tauri::AppHandle>,
) -> Result<(), String> {
    command
        .arg("-progress")
        .arg("pipe:1")
        .arg("-nostats")
        .stdin(if mix.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = command.spawn().map_err(|error| {
        if error.raw_os_error() == Some(206) {
            "FFmpeg could not start because the export command is too long for Windows (error 206)."
                .to_string()
        } else {
            error.to_string()
        }
    })?;

    let max_pct = AtomicU8::new(if mix.is_some() { 68 } else { 10 });
    let start_pct: u8 = if mix.is_some() { 68 } else { 10 };
    let emit_monotonic = |phase: &str, cur: usize, tot: usize, raw_pct: u8| {
        let clamped = raw_pct.min(99);
        let mut current = max_pct.load(Ordering::Relaxed);
        while clamped > current {
            match max_pct.compare_exchange_weak(
                current,
                clamped,
                Ordering::Relaxed,
                Ordering::Relaxed,
            ) {
                Ok(_) => {
                    emit_dub_export_progress(app, phase, cur, tot, clamped);
                    break;
                }
                Err(actual) => current = actual,
            }
        }
    };

    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let safe_total = total_duration_sec.max(0.1) as f64;
    let mut raw_stderr = String::new();
    let mut pipe_err: Option<String> = None;

    std::thread::scope(|scope| {
        let stderr_handle = stderr.map(|mut s| {
            scope.spawn(move || {
                let mut buf = String::new();
                let _ = s.read_to_string(&mut buf);
                buf
            })
        });

        let stdout_handle = stdout.map(|out| {
            let emit_ref = &emit_monotonic;
            scope.spawn(move || {
                let reader = BufReader::new(out);
                for line in reader.lines().map_while(Result::ok) {
                    if let Some(us_str) = line.strip_prefix("out_time_us=")
                        && let Ok(us) = us_str.trim().parse::<i64>()
                        && us >= 0
                    {
                        let ratio = ((us as f64 / 1_000_000.0) / safe_total).clamp(0.0, 1.0);
                        let span = (99 - start_pct) as f64;
                        let pct = (start_pct + (ratio * span).round() as u8).min(99);
                        emit_ref("encoding", pct as usize, 100, pct);
                    }
                }
            })
        });

        if let (Some(mut stdin_pipe), Some(mix_data)) = (stdin, mix) {
            let mut buffered = std::io::BufWriter::with_capacity(256 * 1024, &mut stdin_pipe);
            let mix_cb = |phase: &str, cur: usize, tot: usize, pct: u8| {
                emit_monotonic(phase, cur, tot, pct);
            };
            if let Err(err) =
                mix_data.stream_s16le_to_io(&mut buffered, "mixing", 68, 80, Some(&mix_cb))
                && err.kind() != std::io::ErrorKind::BrokenPipe
            {
                pipe_err = Some(format!("Failed streaming PCM audio to FFmpeg: {err}"));
            }
            if pipe_err.is_none()
                && let Err(err) = buffered.flush()
                && err.kind() != std::io::ErrorKind::BrokenPipe
            {
                pipe_err = Some(format!("Failed flushing PCM audio to FFmpeg: {err}"));
            }
        }

        if let Some(h) = stdout_handle {
            let _ = h.join();
        }
        if let Some(h) = stderr_handle
            && let Ok(text) = h.join()
        {
            raw_stderr = text;
        }
    });

    let status = child.wait().map_err(|e| format!("{failure_prefix}: {e}"))?;

    if !status.success() {
        return Err(format!(
            "{failure_prefix}: {}",
            format_compact_ffmpeg_stderr(&raw_stderr)
        ));
    }
    if let Some(err) = pipe_err {
        return Err(err);
    }
    Ok(())
}

struct PreparedParallelDubExport {
    total_duration: f32,
    clips: Vec<audio::parallel_export::ParallelClipInput>,
    options: audio::parallel_export::ParallelExportOptions,
}

fn prepare_parallel_dub_export(
    output_path: &str,
    entries: &[SubtitleEntry],
    extra_min_duration: Option<f32>,
    empty_duration_error: &str,
    config: &DubExportFilterConfig,
) -> Result<PreparedParallelDubExport, String> {
    let sub_duration = max_subtitle_end_seconds(entries);
    let total_duration = extra_min_duration.map_or(sub_duration, |d| d.max(sub_duration));
    if total_duration <= 0.0 {
        return Err(empty_duration_error.to_string());
    }
    ensure_export_parent_dir(output_path)?;

    let target_lufs = if config.normalize_loudness {
        Some(validate_export_target_lufs(config.target_lufs)?)
    } else {
        None
    };
    let max_speedup = validate_optional_max_speedup(config.max_speedup)?;
    let raw_clips = collect_export_clips(entries, total_duration, config.smart_placement)?;

    let effective_total_duration = if config.allow_tail_overlap && extra_min_duration.is_none() {
        raw_clips.iter().fold(total_duration, |acc, clip| {
            let speed = match max_speedup {
                Some(cap) if cap >= 1.0 => (clip.audio_duration / clip.slot_duration.max(0.05))
                    .max(1.0)
                    .min(cap),
                _ => (clip.audio_duration / clip.slot_duration.max(0.05)).max(1.0),
            };
            let fitted_len = clip.audio_duration / speed.max(1.0);
            acc.max(clip.start + fitted_len)
        })
    } else {
        total_duration
    };

    let lufs_by_path: std::collections::HashMap<PathBuf, f32> = entries
        .iter()
        .filter_map(|e| {
            let p = e
                .audio_file
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())?;
            let lufs = e.audio_lufs.filter(|v| v.is_finite())?;
            Some((PathBuf::from(p), lufs))
        })
        .collect();

    let clips = raw_clips
        .into_iter()
        .map(|clip| {
            let measured_lufs = lufs_by_path.get(&clip.audio_path).copied();
            audio::parallel_export::ParallelClipInput {
                audio_path: clip.audio_path,
                start: clip.start,
                slot_duration: clip.slot_duration,
                measured_lufs,
            }
        })
        .collect();

    Ok(PreparedParallelDubExport {
        total_duration: effective_total_duration,
        clips,
        options: audio::parallel_export::ParallelExportOptions {
            target_lufs,
            max_speedup,
            normalize_per_clip: config.normalize_per_clip,
            clip_fade_ms: config.clip_fade_ms.min(200),
            allow_tail_overlap: config.allow_tail_overlap,
        },
    })
}

fn export_audio_blocking(
    app: Option<&tauri::AppHandle>,
    request: ExportDubbedAudioRequest,
) -> Result<(), String> {
    validate_audio_export_path(&request.path)?;
    emit_dub_export_progress(app, "preparing", 0, 1, 2);
    let prepared = prepare_parallel_dub_export(
        &request.path,
        &request.entries,
        None,
        "Cannot export audio without a valid subtitle duration",
        &request.filter,
    )?;

    let out_path = Path::new(&request.path);
    let is_wav_output = out_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("wav"));

    let progress_cb = |phase: &str, cur: usize, tot: usize, pct: u8| {
        emit_dub_export_progress(app, phase, cur, tot, pct);
    };
    let mix = audio::parallel_export::PreparedDubMix::build(
        &prepared.clips,
        prepared.total_duration,
        prepared.options,
        Some(&progress_cb),
    )?;

    if is_wav_output {
        mix.write_wav_file(out_path, Some(&progress_cb))?;
        emit_dub_export_progress(app, "done", 1, 1, 100);
        return Ok(());
    }

    let mut command = background_command("ffmpeg");
    command
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-threads")
        .arg("0")
        .arg("-y")
        .arg("-f")
        .arg("s16le")
        .arg("-ar")
        .arg(audio::parallel_export::EXPORT_SAMPLE_RATE.to_string())
        .arg("-ac")
        .arg("1")
        .arg("-i")
        .arg("pipe:0")
        .arg("-t")
        .arg(format!("{:.3}", prepared.total_duration));
    append_audio_codec_and_output(&mut command, out_path);

    run_ffmpeg_with_pcm_pipe_and_progress(
        &mut command,
        &mix,
        "FFmpeg audio export failed",
        prepared.total_duration,
        app,
    )?;
    emit_dub_export_progress(app, "done", 1, 1, 100);
    Ok(())
}

fn fit_row_audio_to_slot_blocking(
    mut entry: SubtitleEntry,
    max_speedup: Option<f32>,
    fallback_dir: &Path,
) -> Result<SubtitleEntry, String> {
    let source_str = entry
        .audio_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or("Subtitle row has no generated audio to fit".to_string())?;
    let source_path = PathBuf::from(source_str);
    if !source_path.is_file() {
        return Err(format!(
            "Audio file does not exist: {}",
            source_path.display()
        ));
    }

    let start = parse_timestamp_seconds(&entry.start_time)
        .ok_or_else(|| "Invalid subtitle start timestamp".to_string())?;
    let end = parse_timestamp_seconds(&entry.end_time)
        .ok_or_else(|| "Invalid subtitle end timestamp".to_string())?;
    let slot_duration = (end - start).max(0.0);
    if slot_duration <= 0.05 {
        return Err("Subtitle slot duration must be greater than 0.05 seconds".to_string());
    }

    let audio_duration = audio::probe_duration(&source_path).map_err(|error| error.to_string())?;
    if audio_duration <= slot_duration + 0.01 {
        return postprocess_generated_entry_with_options(entry, false).map_err(|e| e.to_string());
    }

    let max_cap = validate_optional_max_speedup(max_speedup)?;
    let raw_factor = audio_duration / (slot_duration * 0.985);
    let factor = match max_cap {
        Some(cap) => raw_factor.min(cap),
        None => raw_factor,
    };
    if factor <= 1.005 {
        return Ok(entry);
    }

    let tempo_filter = atempo_filter(factor);
    let parent = source_path.parent().unwrap_or(fallback_dir);
    let stem = source_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("audio");
    let base_stem = stem.split("_fit_").next().unwrap_or(stem);
    let ext = source_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("mp3");
    let speed_tag = (factor * 100.0).round() as u32;
    let fitted_path = parent.join(format!("{base_stem}_fit_{speed_tag}.{ext}"));

    let mut command = background_command("ffmpeg");
    command
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-y")
        .arg("-i")
        .arg(&source_path)
        .arg("-af")
        .arg(&tempo_filter);
    append_audio_codec_and_output(&mut command, &fitted_path);

    run_ffmpeg_export_command(&mut command, "FFmpeg row time-stretch failed")?;

    entry.audio_file = Some(fitted_path.to_string_lossy().to_string());
    postprocess_generated_entry_with_options(entry, false).map_err(|error| error.to_string())
}

fn video_has_audio_stream(video_path: &Path) -> bool {
    let Ok(output) = background_command("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "a",
            "-show_entries",
            "stream=index",
            "-of",
            "csv=p=0",
        ])
        .arg(video_path)
        .output()
    else {
        return false;
    };
    output.status.success() && !String::from_utf8_lossy(&output.stdout).trim().is_empty()
}

#[cfg(test)]
pub(crate) fn build_video_mux_filter(
    dub_filter: &str,
    has_original_audio: bool,
    audio_mix_mode: &str,
    original_audio_volume: f32,
) -> String {
    build_video_mux_filter_with_options(
        dub_filter,
        has_original_audio,
        audio_mix_mode,
        original_audio_volume,
        None,
        None,
    )
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SurroundLayoutSpec {
    pub layout: &'static str,
    pub all_channels_pan: &'static str,
    pub voice_pan: &'static str,
    pub aac_bitrate: &'static str,
}

pub(crate) fn resolve_surround_layout_spec(
    channels: u32,
    raw_layout: Option<&str>,
) -> Option<SurroundLayoutSpec> {
    if channels <= 2 {
        return None;
    }
    let normalized = raw_layout.unwrap_or("").trim().to_ascii_lowercase();
    if normalized.contains("5.1(side)") || (channels == 6 && normalized.is_empty()) {
        return Some(SurroundLayoutSpec {
            layout: "5.1(side)",
            all_channels_pan: "FL=c0|FR=c0|FC=c0|LFE=c0|SL=c0|SR=c0",
            voice_pan: "FC=c0",
            aac_bitrate: "384k",
        });
    }
    if normalized.contains("5.1") || channels == 6 {
        return Some(SurroundLayoutSpec {
            layout: "5.1",
            all_channels_pan: "FL=c0|FR=c0|FC=c0|LFE=c0|BL=c0|BR=c0",
            voice_pan: "FC=c0",
            aac_bitrate: "384k",
        });
    }
    if normalized.contains("7.1") || channels >= 8 {
        return Some(SurroundLayoutSpec {
            layout: "7.1",
            all_channels_pan: "FL=c0|FR=c0|FC=c0|LFE=c0|BL=c0|BR=c0|SL=c0|SR=c0",
            voice_pan: "FC=c0",
            aac_bitrate: "448k",
        });
    }
    if normalized.contains("quad") || channels == 4 {
        return Some(SurroundLayoutSpec {
            layout: "quad",
            all_channels_pan: "FL=c0|FR=c0|BL=c0|BR=c0",
            voice_pan: "FL=0.707*c0|FR=0.707*c0",
            aac_bitrate: "320k",
        });
    }
    if channels == 3 {
        return Some(SurroundLayoutSpec {
            layout: "3.0",
            all_channels_pan: "FL=c0|FR=c0|FC=c0",
            voice_pan: "FC=c0",
            aac_bitrate: "256k",
        });
    }
    None
}

fn resolve_target_surround_spec(
    request: &ExportDubbedVideoRequest,
    probed: Option<&MediaFileProbeResult>,
) -> Option<SurroundLayoutSpec> {
    if !request.preserve_surround_channels || request.audio_mix_mode == "replace" {
        return None;
    }
    let probe = probed?;
    let target_stream = if let Some(idx) = request.target_original_audio_stream_index {
        probe
            .streams
            .iter()
            .find(|s| s.codec_type == "audio" && s.stream_index == idx)
    } else {
        probe.streams.iter().find(|s| s.codec_type == "audio")
    }?;
    let channels = target_stream.channels.unwrap_or(2);
    resolve_surround_layout_spec(channels, target_stream.channel_layout.as_deref())
}

#[cfg(test)]
pub(crate) fn build_video_mux_filter_with_options(
    dub_filter: &str,
    has_original_audio: bool,
    audio_mix_mode: &str,
    original_audio_volume: f32,
    target_original_stream_index: Option<usize>,
    duck_attenuation_percent: Option<f32>,
) -> String {
    build_video_mux_filter_with_surround(
        dub_filter,
        has_original_audio,
        audio_mix_mode,
        original_audio_volume,
        target_original_stream_index,
        duck_attenuation_percent,
        None,
    )
}

#[cfg(test)]
pub(crate) fn build_video_mux_filter_with_surround(
    dub_filter: &str,
    has_original_audio: bool,
    audio_mix_mode: &str,
    original_audio_volume: f32,
    target_original_stream_index: Option<usize>,
    duck_attenuation_percent: Option<f32>,
    surround_spec: Option<&SurroundLayoutSpec>,
) -> String {
    build_video_mux_filter_with_background(
        dub_filter,
        has_original_audio,
        audio_mix_mode,
        original_audio_volume,
        target_original_stream_index,
        duck_attenuation_percent,
        surround_spec,
        false,
    )
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn build_video_mux_filter_with_background(
    dub_filter: &str,
    has_original_audio: bool,
    audio_mix_mode: &str,
    original_audio_volume: f32,
    target_original_stream_index: Option<usize>,
    duck_attenuation_percent: Option<f32>,
    surround_spec: Option<&SurroundLayoutSpec>,
    use_external_background: bool,
) -> String {
    let dub_prefixed = dub_filter.replacen("[out]", "[dub]", 1);
    let vol = original_audio_volume.clamp(0.0, 2.0);
    let effective_has_base = use_external_background || has_original_audio;
    if !effective_has_base || audio_mix_mode == "replace" {
        return format!("{dub_prefixed};[dub]anull[out]");
    }
    let orig_ref = if use_external_background {
        "[2:a:0]".to_string()
    } else {
        match target_original_stream_index {
            Some(idx) => format!("[0:{idx}]"),
            None => "[0:a:0]".to_string(),
        }
    };
    let effective_mix = if audio_mix_mode == "mix" {
        true
    } else if let Some(pct) = duck_attenuation_percent {
        pct.clamp(0.0, 100.0) <= 0.5
    } else {
        false
    };
    if let Some(spec) = surround_spec {
        let layout = spec.layout;
        if effective_mix {
            return format!(
                "{dub_prefixed};{orig_ref}volume={vol:.3},aresample=48000,aformat=sample_rates=48000:channel_layouts={layout}[orig];[dub]aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,pan={layout}|{voice_pan}[dub_st];[orig][dub_st]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.89:attack=5:release=50:level=disabled[out]",
                voice_pan = spec.voice_pan
            );
        }
        let (threshold, ratio) = match duck_attenuation_percent {
            Some(pct) => {
                let norm = (pct.clamp(0.0, 100.0)) / 100.0;
                let r = 1.0 + norm * 19.0;
                let t = (0.045 - norm * 0.040).clamp(0.004, 0.05);
                (t, r)
            }
            None => (0.02_f32, 6.0_f32),
        };
        return format!(
            "{dub_prefixed};{orig_ref}volume={vol:.3},aresample=48000,aformat=sample_rates=48000:channel_layouts={layout}[orig];[dub]aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,asplit=2[dub_m_sc][dub_m_mix];[dub_m_sc]pan={layout}|{all_pan}[dub_sc];[dub_m_mix]pan={layout}|{voice_pan}[dub_mix];[orig][dub_sc]sidechaincompress=threshold={threshold:.4}:ratio={ratio:.2}:attack=5:release=300:makeup=1[ducked];[ducked][dub_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.89:attack=5:release=50:level=disabled[out]",
            all_pan = spec.all_channels_pan,
            voice_pan = spec.voice_pan
        );
    }
    if effective_mix {
        return format!(
            "{dub_prefixed};{orig_ref}volume={vol:.3},aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo[orig];[dub]aformat=channel_layouts=stereo[dub_st];[orig][dub_st]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.89:attack=5:release=50:level=disabled[out]"
        );
    }
    let (threshold, ratio) = match duck_attenuation_percent {
        Some(pct) => {
            let norm = (pct.clamp(0.0, 100.0)) / 100.0;
            let r = 1.0 + norm * 19.0;
            let t = (0.045 - norm * 0.040).clamp(0.004, 0.05);
            (t, r)
        }
        None => (0.02_f32, 6.0_f32),
    };
    format!(
        "{dub_prefixed};{orig_ref}volume={vol:.3},aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo[orig];[dub]aformat=channel_layouts=stereo,asplit=2[dub_sc][dub_mix];[orig][dub_sc]sidechaincompress=threshold={threshold:.4}:ratio={ratio:.2}:attack=5:release=300:makeup=1[ducked];[ducked][dub_mix]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.89:attack=5:release=50:level=disabled[out]"
    )
}

fn is_mp4_family_output(output_path: &Path) -> bool {
    output_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "mp4" | "m4v" | "mov"))
}

fn is_graphic_subtitle_codec(codec_name: &str) -> bool {
    matches!(
        codec_name.to_ascii_lowercase().as_str(),
        "hdmv_pgs_subtitle" | "pgssub" | "dvd_subtitle" | "dvdsub" | "dvb_subtitle" | "xsub"
    )
}

pub(crate) fn can_stream_copy_dub_audio(dub_audio_path: &Path, output_path: &Path) -> bool {
    let Some(ext) = dub_audio_path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    if is_mp4_family_output(output_path) {
        matches!(lower.as_str(), "aac" | "m4a" | "mp3" | "ac3" | "eac3")
    } else {
        matches!(
            lower.as_str(),
            "mp3" | "aac" | "m4a" | "opus" | "ogg" | "vorbis" | "flac" | "ac3" | "eac3" | "dts"
        )
    }
}

pub(crate) fn append_video_mux_stream_args(
    command: &mut std::process::Command,
    request: &ExportDubbedVideoRequest,
    probed: Option<&MediaFileProbeResult>,
) -> Result<(), String> {
    append_video_mux_stream_args_with_options(command, request, probed, false)
}

pub(crate) fn append_video_mux_stream_args_with_options(
    command: &mut std::process::Command,
    request: &ExportDubbedVideoRequest,
    probed: Option<&MediaFileProbeResult>,
    stream_copy_dub_audio: bool,
) -> Result<(), String> {
    let output_path = Path::new(&request.output_path);
    let is_mp4 = is_mp4_family_output(output_path);
    let dub_map_arg = if stream_copy_dub_audio {
        "1:a:0"
    } else {
        "[out]"
    };

    let dub_lang = request
        .dub_track_language
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let dub_title = request
        .dub_track_title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let dub_aac_bitrate = resolve_target_surround_spec(request, probed)
        .map(|s| s.aac_bitrate)
        .unwrap_or("192k");

    let Some(kept_indices) = request.kept_stream_indices.as_ref() else {
        command
            .arg("-map")
            .arg("0:v:0")
            .arg("-map")
            .arg(dub_map_arg)
            .arg("-c:v")
            .arg("copy");
        if stream_copy_dub_audio {
            command.arg("-c:a").arg("copy");
        } else {
            command
                .arg("-c:a")
                .arg("aac")
                .arg("-b:a")
                .arg(dub_aac_bitrate);
        }
        if let Some(lang) = dub_lang {
            command
                .arg("-metadata:s:a:0")
                .arg(format!("language={lang}"));
        }
        if let Some(title) = dub_title {
            command.arg("-metadata:s:a:0").arg(format!("title={title}"));
        }
        if let Some(is_def) = request.dub_track_default {
            command
                .arg("-disposition:a:0")
                .arg(if is_def { "default" } else { "0" });
        }
        return Ok(());
    };

    let probe = probed.ok_or_else(|| "Source video stream metadata is unavailable".to_string())?;
    let kept_set: HashSet<usize> = kept_indices.iter().copied().collect();

    let kept_videos: Vec<_> = probe
        .streams
        .iter()
        .filter(|s| s.codec_type == "video" && kept_set.contains(&s.stream_index))
        .collect();
    if probe.streams.iter().any(|s| s.codec_type == "video") && kept_videos.is_empty() {
        return Err("Select at least one video stream to export".to_string());
    }

    let kept_audios: Vec<_> = probe
        .streams
        .iter()
        .filter(|s| s.codec_type == "audio" && kept_set.contains(&s.stream_index))
        .collect();

    let kept_subs: Vec<_> = probe
        .streams
        .iter()
        .filter(|s| s.codec_type == "subtitle" && kept_set.contains(&s.stream_index))
        .collect();

    if is_mp4 {
        for sub in &kept_subs {
            if is_graphic_subtitle_codec(&sub.codec_name) {
                return Err(format!(
                    "Graphic subtitle stream #{} ({}) cannot be muxed into MP4. Switch output format to MKV or uncheck that subtitle track.",
                    sub.stream_index, sub.codec_name
                ));
            }
        }
    }

    for v in &kept_videos {
        command.arg("-map").arg(format!("0:{}", v.stream_index));
    }
    command.arg("-map").arg(dub_map_arg);
    for a in &kept_audios {
        command.arg("-map").arg(format!("0:{}", a.stream_index));
    }
    for s in &kept_subs {
        command.arg("-map").arg(format!("0:{}", s.stream_index));
    }

    if !kept_videos.is_empty() {
        command.arg("-c:v").arg("copy");
    }

    // Output audio stream 0 is always our dubbed/mixed stream.
    if stream_copy_dub_audio {
        command.arg("-c:a:0").arg("copy");
    } else {
        command
            .arg("-c:a:0")
            .arg("aac")
            .arg("-b:a:0")
            .arg(dub_aac_bitrate);
    }
    if let Some(lang) = dub_lang {
        command
            .arg("-metadata:s:a:0")
            .arg(format!("language={lang}"));
    }
    if let Some(title) = dub_title {
        command.arg("-metadata:s:a:0").arg(format!("title={title}"));
    }
    let dub_is_default = request.dub_track_default.unwrap_or(true);
    command
        .arg("-disposition:a:0")
        .arg(if dub_is_default { "default" } else { "0" });

    for (idx, a) in kept_audios.iter().enumerate() {
        let out_a_idx = idx + 1;
        command.arg(format!("-c:a:{out_a_idx}")).arg("copy");
        let is_default =
            !dub_is_default && request.default_audio_stream_index == Some(a.stream_index);
        command
            .arg(format!("-disposition:a:{out_a_idx}"))
            .arg(if is_default { "default" } else { "0" });
    }

    for (idx, s) in kept_subs.iter().enumerate() {
        let codec_target = if is_mp4 && !s.codec_name.eq_ignore_ascii_case("mov_text") {
            "mov_text"
        } else {
            "copy"
        };
        command.arg(format!("-c:s:{idx}")).arg(codec_target);
        let is_default = request.default_subtitle_stream_index == Some(s.stream_index);
        command
            .arg(format!("-disposition:s:{idx}"))
            .arg(if is_default { "default" } else { "0" });
    }

    Ok(())
}

fn export_video_blocking(
    app: Option<&tauri::AppHandle>,
    request: ExportDubbedVideoRequest,
) -> Result<(), String> {
    validate_audio_export_path(&request.output_path)?;
    let video_path = Path::new(&request.video_path);
    if !video_path.is_file() {
        return Err(format!(
            "Source video file does not exist: {}",
            video_path.display()
        ));
    }

    let external_dub_audio = request
        .dub_audio_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    if let Some(ref dub_path) = external_dub_audio
        && !dub_path.is_file()
    {
        return Err(format!(
            "External dubbed audio file does not exist: {}",
            dub_path.display()
        ));
    }

    let background_audio = request
        .background_audio_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    if let Some(ref bg_path) = background_audio
        && !bg_path.is_file()
    {
        return Err(format!(
            "Background M&E audio file does not exist: {}",
            bg_path.display()
        ));
    }

    emit_dub_export_progress(app, "preparing", 0, 1, 2);

    let probed_video = if request.kept_stream_indices.is_some()
        || request.target_original_audio_stream_index.is_some()
        || request.preserve_surround_channels
    {
        FfmpegExtractor::probe_media_streams(&request.video_path).ok()
    } else {
        None
    };

    let surround_spec = if background_audio.is_some() {
        None
    } else {
        resolve_target_surround_spec(&request, probed_video.as_ref())
    };

    let has_original_audio = if let Some(target_idx) = request.target_original_audio_stream_index {
        if let Some(ref probe) = probed_video {
            probe
                .streams
                .iter()
                .any(|s| s.codec_type == "audio" && s.stream_index == target_idx)
        } else {
            video_has_audio_stream(video_path)
        }
    } else {
        video_has_audio_stream(video_path)
    };
    let use_external_background = background_audio.is_some() && request.audio_mix_mode != "replace";

    if let Some(dub_audio_path) = external_dub_audio {
        let video_dur = audio::probe_duration(video_path).ok().filter(|d| *d > 0.05);
        let dub_dur = audio::probe_duration(&dub_audio_path)
            .ok()
            .filter(|d| *d > 0.05);
        let total_duration = video_dur
            .or(dub_dur)
            .ok_or_else(|| "Cannot export video without a valid duration".to_string())?;

        let target_lufs = if request.filter.normalize_loudness {
            Some(validate_export_target_lufs(request.filter.target_lufs)?)
        } else {
            None
        };

        let use_pure_stream_copy = target_lufs.is_none()
            && !use_external_background
            && (!has_original_audio || request.audio_mix_mode == "replace")
            && can_stream_copy_dub_audio(&dub_audio_path, Path::new(&request.output_path));

        if use_pure_stream_copy {
            let mut command = background_command("ffmpeg");
            command
                .arg("-hide_banner")
                .arg("-loglevel")
                .arg("error")
                .arg("-threads")
                .arg("0")
                .arg("-y")
                .arg("-i")
                .arg(video_path)
                .arg("-i")
                .arg(&dub_audio_path);

            append_video_mux_stream_args_with_options(
                &mut command,
                &request,
                probed_video.as_ref(),
                true,
            )?;
            command.arg(&request.output_path);

            run_ffmpeg_with_optional_pcm_pipe_and_progress(
                &mut command,
                None,
                "FFmpeg video dubbing export failed",
                total_duration,
                app,
            )?;
            emit_dub_export_progress(app, "done", 1, 1, 100);
            return Ok(());
        }

        let base_dub_filter = if let Some(lufs) = target_lufs {
            let linear_gain =
                audio::parallel_export::compute_external_audio_linear_gain(&dub_audio_path, lufs);
            format!(
                "[1:a:0]asetpts=PTS-STARTPTS,volume={linear_gain:.4},alimiter=limit=0.89:attack=5:release=50:level=disabled,apad[out]"
            )
        } else {
            "[1:a:0]asetpts=PTS-STARTPTS,apad[out]".to_string()
        };
        let full_filter = build_video_mux_filter_with_background(
            &base_dub_filter,
            has_original_audio,
            &request.audio_mix_mode,
            request.original_audio_volume,
            request.target_original_audio_stream_index,
            request.duck_attenuation_percent,
            surround_spec.as_ref(),
            use_external_background,
        );
        let (_filter_temp, filter_path) =
            write_temp_filter_script("video-dub-filter.txt", &full_filter)?;

        let mut command = background_command("ffmpeg");
        command
            .arg("-hide_banner")
            .arg("-loglevel")
            .arg("error")
            .arg("-threads")
            .arg("0")
            .arg("-y")
            .arg("-i")
            .arg(video_path)
            .arg("-i")
            .arg(&dub_audio_path);
        if use_external_background && let Some(ref bg_path) = background_audio {
            command.arg("-i").arg(bg_path);
        }
        command.arg("-filter_complex_script").arg(&filter_path);

        append_video_mux_stream_args_with_options(
            &mut command,
            &request,
            probed_video.as_ref(),
            false,
        )?;
        command.arg("-shortest").arg(&request.output_path);

        run_ffmpeg_with_optional_pcm_pipe_and_progress(
            &mut command,
            None,
            "FFmpeg video dubbing export failed",
            total_duration,
            app,
        )?;
        emit_dub_export_progress(app, "done", 1, 1, 100);
        return Ok(());
    }

    let prepared = prepare_parallel_dub_export(
        &request.output_path,
        &request.entries,
        audio::probe_duration(video_path).ok(),
        "Cannot export video without a valid duration",
        &request.filter,
    )?;

    let progress_cb = |phase: &str, cur: usize, tot: usize, pct: u8| {
        emit_dub_export_progress(app, phase, cur, tot, pct);
    };
    let mix = audio::parallel_export::PreparedDubMix::build(
        &prepared.clips,
        prepared.total_duration,
        prepared.options,
        Some(&progress_cb),
    )?;

    let base_dub_filter = "[1:a:0]asetpts=PTS-STARTPTS[out]".to_string();
    let full_filter = build_video_mux_filter_with_background(
        &base_dub_filter,
        has_original_audio,
        &request.audio_mix_mode,
        request.original_audio_volume,
        request.target_original_audio_stream_index,
        request.duck_attenuation_percent,
        surround_spec.as_ref(),
        use_external_background,
    );

    let (_filter_temp, filter_path) =
        write_temp_filter_script("video-dub-filter.txt", &full_filter)?;

    let mut command = background_command("ffmpeg");
    command
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-threads")
        .arg("0")
        .arg("-y")
        .arg("-i")
        .arg(video_path)
        .arg("-f")
        .arg("s16le")
        .arg("-ar")
        .arg(audio::parallel_export::EXPORT_SAMPLE_RATE.to_string())
        .arg("-ac")
        .arg("1")
        .arg("-i")
        .arg("pipe:0");
    if use_external_background && let Some(ref bg_path) = background_audio {
        command.arg("-i").arg(bg_path);
    }
    command.arg("-filter_complex_script").arg(&filter_path);

    append_video_mux_stream_args(&mut command, &request, probed_video.as_ref())?;
    command.arg("-shortest").arg(&request.output_path);

    run_ffmpeg_with_pcm_pipe_and_progress(
        &mut command,
        &mix,
        "FFmpeg video dubbing export failed",
        prepared.total_duration,
        app,
    )?;
    emit_dub_export_progress(app, "done", 1, 1, 100);
    Ok(())
}

fn normalize_audio_ref_key(path: &Path) -> String {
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

pub(crate) fn build_audio_export_filter_with_config(
    clips: &[AudioExportClip],
    total_duration: f32,
    options: AudioExportFilterOptions,
) -> String {
    let filter = if clips.is_empty() {
        format_silence_filter(total_duration, "[out]")
    } else if audio_export_clips_overlap(clips) {
        build_audio_export_mix_filter(clips, total_duration, options)
    } else {
        build_audio_export_concat_filter(clips, total_duration, options)
    };

    let Some(target_lufs) = options.target_lufs else {
        return filter;
    };

    filter.replacen(
        "[out]",
        &format!(",loudnorm=I={target_lufs:.1}:TP=-1.5:LRA=11[out]"),
        1,
    )
}

fn audio_export_clips_overlap(clips: &[AudioExportClip]) -> bool {
    let mut occupied_until = 0.0_f32;
    for clip in clips {
        if clip.start + 0.001 < occupied_until {
            return true;
        }
        occupied_until = occupied_until.max(clip.start + clip.slot_duration);
    }
    false
}

fn audio_clip_prepare_filters(clip: &AudioExportClip, options: AudioExportFilterOptions) -> String {
    let raw_speed = if clip.audio_duration > clip.slot_duration {
        clip.audio_duration / clip.slot_duration
    } else {
        1.0
    };
    let speed = match options.max_speedup {
        Some(cap) if cap > 1.0 => raw_speed.min(cap),
        _ => raw_speed,
    };
    let mut chain = Vec::new();
    let tempo = atempo_filter(speed);
    if !tempo.is_empty() {
        chain.push(tempo);
    }
    if options.normalize_per_clip {
        let per_clip_lufs = options.target_lufs.unwrap_or(-16.0);
        chain.push(format!("loudnorm=I={per_clip_lufs:.1}:TP=-1.5:LRA=11"));
    }
    if options.clip_fade_ms > 0 {
        let stretched_duration = if speed > 1.0 {
            clip.audio_duration / speed
        } else {
            clip.audio_duration
        };
        let active_duration = stretched_duration.min(clip.slot_duration);
        let fade_sec = (options.clip_fade_ms as f32 / 1000.0).min(active_duration * 0.25);
        if fade_sec >= 0.002 && active_duration > fade_sec * 2.0 {
            let fade_out_start = (active_duration - fade_sec).max(0.0);
            chain.push(format!("atrim=duration={active_duration:.3}"));
            chain.push(format!("afade=t=in:st=0:d={fade_sec:.3}"));
            chain.push(format!(
                "afade=t=out:st={fade_out_start:.3}:d={fade_sec:.3}"
            ));
        }
    }
    if chain.is_empty() {
        String::new()
    } else {
        format!("{},", chain.join(","))
    }
}

fn format_silence_filter(duration_sec: f32, output_label: &str) -> String {
    format!(
        "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration={duration_sec:.3},asetpts=PTS-STARTPTS{output_label}"
    )
}

fn format_clip_source_filter(
    clip: &AudioExportClip,
    options: AudioExportFilterOptions,
    pad_to_slot: bool,
) -> String {
    let pad = if pad_to_slot { "apad," } else { "" };
    format!(
        "amovie=filename={},aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,{}{}atrim=duration={:.3},asetpts=PTS-STARTPTS",
        escape_ffmpeg_filter_path(&clip.audio_path),
        audio_clip_prepare_filters(clip, options),
        pad,
        clip.slot_duration,
    )
}

fn build_audio_export_concat_filter(
    clips: &[AudioExportClip],
    total_duration: f32,
    options: AudioExportFilterOptions,
) -> String {
    let mut parts = Vec::with_capacity(clips.len() * 2 + 2);
    let mut labels = Vec::with_capacity(clips.len() * 2 + 1);
    let mut cursor = 0.0_f32;
    let mut segment_index = 0;

    for clip in clips {
        let gap_duration = (clip.start - cursor).max(0.0);
        if gap_duration > 0.001 {
            let label = format!("[gap{segment_index}]");
            parts.push(format_silence_filter(gap_duration, &label));
            labels.push(label);
            segment_index += 1;
        }

        let label = format!("[clip{segment_index}]");
        parts.push(format!(
            "{}{label}",
            format_clip_source_filter(clip, options, true)
        ));
        labels.push(label);
        segment_index += 1;
        cursor = cursor.max(clip.start + clip.slot_duration);
    }

    let tail_duration = (total_duration - cursor).max(0.0);
    if tail_duration > 0.001 {
        let label = format!("[tail{segment_index}]");
        parts.push(format_silence_filter(tail_duration, &label));
        labels.push(label);
    }

    let inputs = labels.join("");
    parts.push(format!(
        "{inputs}concat=n={}:v=0:a=1,atrim=duration={total_duration:.3},asetpts=PTS-STARTPTS[out]",
        labels.len()
    ));
    parts.join(";")
}

fn build_audio_export_mix_filter(
    clips: &[AudioExportClip],
    total_duration: f32,
    options: AudioExportFilterOptions,
) -> String {
    let mut parts = vec![format_silence_filter(total_duration, "[base]")];
    for (idx, clip) in clips.iter().enumerate() {
        let delay_ms = (clip.start * 1000.0).round().max(0.0) as u32;
        parts.push(format!(
            "{},adelay={delay_ms}|{delay_ms}[a{idx}]",
            format_clip_source_filter(clip, options, false)
        ));
    }

    let inputs = std::iter::once("[base]".to_string())
        .chain((0..clips.len()).map(|idx| format!("[a{idx}]")))
        .collect::<String>();
    parts.push(format!(
        "{inputs}amix=inputs={}:duration=first:dropout_transition=0:normalize=0,atrim=duration={total_duration:.3},alimiter=limit=0.95[out]",
        clips.len() + 1
    ));
    parts.join(";")
}

fn escape_ffmpeg_filter_path(path: &Path) -> String {
    let normalized = path.to_string_lossy().replace('\\', "/");
    let mut escaped = String::with_capacity(normalized.len() + 8);
    for character in normalized.chars() {
        match character {
            ':' => escaped.push_str("\\\\:"),
            ',' | ';' | '[' | ']' => {
                escaped.push('\\');
                escaped.push(character);
            }
            _ => escaped.push(character),
        }
    }
    escaped
}

fn atempo_filter(mut factor: f32) -> String {
    if factor <= 1.0001 {
        return String::new();
    }

    let mut filters = Vec::new();
    while factor > 2.0 {
        filters.push("atempo=2.000".to_string());
        factor /= 2.0;
    }
    filters.push(format!("atempo={factor:.3}"));
    filters.join(",")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_codec_args_match_wav_flac_and_mp3() {
        assert_eq!(audio_codec_args_for_path("out.wav"), ("pcm_s16le", None));
        assert_eq!(audio_codec_args_for_path("out.flac"), ("flac", None));
        assert_eq!(
            audio_codec_args_for_path("out.mp3"),
            ("libmp3lame", Some("192k"))
        );

        let mut wav_cmd = background_command("ffmpeg");
        append_audio_codec_and_output(&mut wav_cmd, Path::new("out.wav"));
        let wav_args: Vec<String> = wav_cmd
            .get_args()
            .map(|a| a.to_string_lossy().to_string())
            .collect();
        assert_eq!(wav_args, vec!["-c:a", "pcm_s16le", "out.wav"]);

        let mut mp3_cmd = background_command("ffmpeg");
        append_audio_codec_and_output(&mut mp3_cmd, Path::new("out.mp3"));
        let mp3_args: Vec<String> = mp3_cmd
            .get_args()
            .map(|a| a.to_string_lossy().to_string())
            .collect();
        assert_eq!(
            mp3_args,
            vec!["-c:a", "libmp3lame", "-b:a", "192k", "out.mp3"]
        );
    }

    #[test]
    fn per_clip_normalization_and_micro_fade_apply_to_individual_clips() {
        let clip = AudioExportClip {
            audio_path: "line.wav".into(),
            start: 0.0,
            slot_duration: 1.5,
            audio_duration: 1.0,
        };
        let filter = build_audio_export_filter_with_config(
            &[clip],
            2.0,
            AudioExportFilterOptions {
                target_lufs: Some(-14.0),
                max_speedup: None,
                normalize_per_clip: true,
                clip_fade_ms: 15,
            },
        );
        assert!(filter.contains(
            "loudnorm=I=-14.0:TP=-1.5:LRA=11,atrim=duration=1.000,afade=t=in:st=0:d=0.015,afade=t=out:st=0.985:d=0.015,apad"
        ));
        assert!(filter.ends_with(",loudnorm=I=-14.0:TP=-1.5:LRA=11[out]"));
    }

    #[test]
    fn video_mux_filter_supports_replace_mix_and_duck() {
        let base = "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=1.000[out]";
        assert!(build_video_mux_filter(base, true, "replace", 0.8).contains("[dub]anull[out]"));
        assert!(build_video_mux_filter(base, true, "mix", 0.5).contains("volume=0.500"));
        assert!(build_video_mux_filter(base, true, "duck", 0.85).contains("sidechaincompress="));
        assert!(build_video_mux_filter(base, false, "duck", 0.85).contains("[dub]anull[out]"));
    }

    #[test]
    fn cleanup_orphaned_audio_deletes_only_unreferenced_audio_files() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("kept.mp3");
        let orphan_mp3 = dir.path().join("orphan.mp3");
        let note = dir.path().join("notes.txt");
        std::fs::write(&kept, b"keep").unwrap();
        std::fs::write(&orphan_mp3, b"123456").unwrap();
        std::fs::write(&note, b"txt").unwrap();

        let summary =
            cleanup_orphaned_audio_in_dir(dir.path(), &[kept.to_string_lossy().to_string()])
                .unwrap();
        assert_eq!(summary.deleted_count, 1);
        assert_eq!(summary.freed_bytes, 6);
        assert_eq!(summary.remaining_count, 1);
        assert!(kept.is_file());
        assert!(!orphan_mp3.exists());
        assert!(note.is_file());
    }

    #[test]
    fn export_blocking_validates_empty_duration_and_missing_video() {
        let dir = tempfile::tempdir().unwrap();
        let audio_out = dir.path().join("out.mp3");
        let audio_req = ExportDubbedAudioRequest {
            path: audio_out.to_string_lossy().to_string(),
            entries: vec![],
            filter: DubExportFilterConfig {
                smart_placement: true,
                normalize_loudness: false,
                target_lufs: -16.0,
                max_speedup: None,
                normalize_per_clip: false,
                clip_fade_ms: 10,
                ..Default::default()
            },
        };
        let audio_err = export_audio_blocking(None, audio_req).unwrap_err();
        assert!(audio_err.contains("valid subtitle duration"));

        let missing_video = dir.path().join("missing.mp4");
        let video_out = dir.path().join("out.mp4");
        let video_req = ExportDubbedVideoRequest {
            video_path: missing_video.to_string_lossy().to_string(),
            output_path: video_out.to_string_lossy().to_string(),
            entries: vec![],
            audio_mix_mode: "duck".to_string(),
            original_audio_volume: 0.7,
            filter: DubExportFilterConfig {
                smart_placement: true,
                normalize_loudness: false,
                target_lufs: -16.0,
                max_speedup: None,
                normalize_per_clip: false,
                clip_fade_ms: 10,
                ..Default::default()
            },
            ..Default::default()
        };
        let video_err = export_video_blocking(None, video_req).unwrap_err();
        assert!(video_err.contains("Source video file does not exist"));

        let empty_audio_path_err = export_audio_blocking(
            None,
            ExportDubbedAudioRequest {
                path: "   ".to_string(),
                entries: vec![],
                filter: DubExportFilterConfig::default(),
            },
        )
        .unwrap_err();
        assert!(empty_audio_path_err.contains("Audio export path cannot be empty"));

        let dummy_video = dir.path().join("dummy.mp4");
        std::fs::write(&dummy_video, b"not-a-real-video").unwrap();
        let zero_dur_video_err = export_video_blocking(
            None,
            ExportDubbedVideoRequest {
                video_path: dummy_video.to_string_lossy().to_string(),
                output_path: video_out.to_string_lossy().to_string(),
                entries: vec![],
                audio_mix_mode: "duck".to_string(),
                original_audio_volume: 0.7,
                filter: DubExportFilterConfig::default(),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(zero_dur_video_err.contains("Cannot export video without a valid duration"));

        let missing_dub_audio = dir.path().join("missing_dub.mp3");
        let missing_dub_err = export_video_blocking(
            None,
            ExportDubbedVideoRequest {
                video_path: dummy_video.to_string_lossy().to_string(),
                output_path: video_out.to_string_lossy().to_string(),
                dub_audio_path: Some(missing_dub_audio.to_string_lossy().to_string()),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert!(missing_dub_err.contains("External dubbed audio file does not exist"));
    }

    #[test]
    fn video_mux_filter_with_options_targets_stream_and_duck_strength() {
        let base = "[1:a:0]asetpts=PTS-STARTPTS[out]";
        let targeted =
            build_video_mux_filter_with_options(base, true, "duck", 0.75, Some(2), Some(90.0));
        assert!(targeted.contains("[0:2]volume=0.750"));
        assert!(
            targeted
                .contains("sidechaincompress=threshold=0.0090:ratio=18.10:attack=5:release=300")
        );
        assert!(targeted.contains("alimiter=limit=0.89:attack=5:release=50:level=disabled"));

        let zero_duck =
            build_video_mux_filter_with_options(base, true, "duck", 0.6, Some(1), Some(0.0));
        assert!(zero_duck.contains("[0:1]volume=0.600"));
        assert!(!zero_duck.contains("sidechaincompress="));

        let spec_51 = resolve_surround_layout_spec(6, Some("5.1(side)")).unwrap();
        assert_eq!(spec_51.layout, "5.1(side)");
        assert_eq!(spec_51.aac_bitrate, "384k");
        let surround_duck = build_video_mux_filter_with_surround(
            base,
            true,
            "duck",
            0.75,
            Some(1),
            Some(75.0),
            Some(&spec_51),
        );
        assert!(surround_duck.contains("channel_layouts=5.1(side)[orig]"));
        assert!(
            surround_duck.contains("pan=5.1(side)|FL=c0|FR=c0|FC=c0|LFE=c0|SL=c0|SR=c0[dub_sc]")
        );
        assert!(surround_duck.contains("pan=5.1(side)|FC=c0[dub_mix]"));
        assert!(surround_duck.contains("alimiter=limit=0.89:attack=5:release=50:level=disabled"));

        let bg_duck = build_video_mux_filter_with_background(
            base,
            false,
            "duck",
            0.85,
            Some(1),
            Some(60.0),
            None,
            true,
        );
        assert!(bg_duck.contains("[2:a:0]volume=0.850"));
        assert!(!bg_duck.contains("[0:1]"));
        assert!(bg_duck.contains("sidechaincompress="));

        let bg_replace = build_video_mux_filter_with_background(
            base, false, "replace", 0.85, None, None, None, true,
        );
        assert!(!bg_replace.contains("[2:a:0]"));
        assert!(bg_replace.ends_with(";[dub]anull[out]"));
    }

    #[test]
    fn append_video_mux_stream_args_maps_selected_streams_and_rejects_pgs_in_mp4() {
        use crate::subtitles::models::{MediaFileProbeResult, MediaStreamInfo};

        let probe = MediaFileProbeResult {
            file_path: "movie.mkv".into(),
            file_name: "movie.mkv".into(),
            container: "Matroska".into(),
            size_bytes: 1000,
            duration_seconds: Some(120.0),
            streams: vec![
                MediaStreamInfo {
                    stream_index: 0,
                    type_index: 0,
                    codec_type: "video".into(),
                    codec_name: "h264".into(),
                    language: "und".into(),
                    title: String::new(),
                    sample_rate: None,
                    channels: None,
                    channel_layout: None,
                    width: Some(1920),
                    height: Some(1080),
                    is_default: true,
                    is_forced: false,
                },
                MediaStreamInfo {
                    stream_index: 1,
                    type_index: 0,
                    codec_type: "audio".into(),
                    codec_name: "eac3".into(),
                    language: "fr".into(),
                    title: "French".into(),
                    sample_rate: Some(48000),
                    channels: Some(6),
                    channel_layout: Some("5.1".into()),
                    width: None,
                    height: None,
                    is_default: true,
                    is_forced: false,
                },
                MediaStreamInfo {
                    stream_index: 2,
                    type_index: 1,
                    codec_type: "audio".into(),
                    codec_name: "eac3".into(),
                    language: "fr".into(),
                    title: "French AD".into(),
                    sample_rate: Some(48000),
                    channels: Some(2),
                    channel_layout: Some("stereo".into()),
                    width: None,
                    height: None,
                    is_default: false,
                    is_forced: false,
                },
                MediaStreamInfo {
                    stream_index: 3,
                    type_index: 0,
                    codec_type: "subtitle".into(),
                    codec_name: "hdmv_pgs_subtitle".into(),
                    language: "pl".into(),
                    title: "Polish PGS".into(),
                    sample_rate: None,
                    channels: None,
                    channel_layout: None,
                    width: None,
                    height: None,
                    is_default: false,
                    is_forced: false,
                },
            ],
        };

        let mut mkv_cmd = background_command("ffmpeg");
        let mkv_req = ExportDubbedVideoRequest {
            video_path: "movie.mkv".into(),
            output_path: "out.mkv".into(),
            kept_stream_indices: Some(vec![0, 2, 3]),
            dub_track_language: Some("pol".into()),
            dub_track_title: Some("Polski Dubbing".into()),
            dub_track_default: Some(true),
            default_subtitle_stream_index: Some(3),
            ..Default::default()
        };
        append_video_mux_stream_args(&mut mkv_cmd, &mkv_req, Some(&probe)).unwrap();
        let mkv_args: Vec<String> = mkv_cmd
            .get_args()
            .map(|a| a.to_string_lossy().to_string())
            .collect();
        assert!(mkv_args.windows(2).any(|w| w == ["-map", "0:0"]));
        assert!(mkv_args.windows(2).any(|w| w == ["-map", "[out]"]));
        assert!(mkv_args.windows(2).any(|w| w == ["-map", "0:2"]));
        assert!(mkv_args.windows(2).any(|w| w == ["-map", "0:3"]));
        assert!(!mkv_args.windows(2).any(|w| w == ["-map", "0:1"]));
        assert!(mkv_args.windows(2).any(|w| w == ["-c:a:1", "copy"]));
        assert!(mkv_args.windows(2).any(|w| w == ["-c:s:0", "copy"]));

        let mut mp4_cmd = background_command("ffmpeg");
        let mp4_req = ExportDubbedVideoRequest {
            output_path: "out.mp4".into(),
            kept_stream_indices: Some(vec![0, 3]),
            ..Default::default()
        };
        let err = append_video_mux_stream_args(&mut mp4_cmd, &mp4_req, Some(&probe)).unwrap_err();
        assert!(err.contains("cannot be muxed into MP4"));

        assert!(can_stream_copy_dub_audio(
            Path::new("dub.mp3"),
            Path::new("out.mkv")
        ));
        assert!(can_stream_copy_dub_audio(
            Path::new("dub.flac"),
            Path::new("out.mkv")
        ));
        assert!(!can_stream_copy_dub_audio(
            Path::new("dub.flac"),
            Path::new("out.mp4")
        ));
        assert!(can_stream_copy_dub_audio(
            Path::new("dub.m4a"),
            Path::new("out.mp4")
        ));

        let mut direct_cmd = background_command("ffmpeg");
        append_video_mux_stream_args_with_options(&mut direct_cmd, &mkv_req, Some(&probe), true)
            .unwrap();
        let direct_args: Vec<String> = direct_cmd
            .get_args()
            .map(|a| a.to_string_lossy().to_string())
            .collect();
        assert!(direct_args.windows(2).any(|w| w == ["-map", "1:a:0"]));
        assert!(direct_args.windows(2).any(|w| w == ["-c:a:0", "copy"]));
        assert!(!direct_args.windows(2).any(|w| w == ["-c:a:0", "aac"]));
    }

    #[test]
    fn prepare_dub_export_filter_validates_lufs_and_clamps_fade() {
        let dir = tempfile::tempdir().unwrap();
        let clip_file = dir.path().join("line.wav");
        std::fs::write(&clip_file, b"RIFF").unwrap();

        let mut entry = SubtitleEntry::new(
            1,
            "00:00:00,000".into(),
            "00:00:01,500".into(),
            0,
            1500,
            "hi".into(),
        );
        entry.translated_text = "czesc".into();
        entry.is_translated = true;
        entry.audio_file = Some(clip_file.to_string_lossy().to_string());
        entry.audio_duration = Some(1.0);

        let ok_filter = prepare_dub_export_filter(
            &[entry.clone()],
            2.0,
            &DubExportFilterConfig {
                smart_placement: false,
                normalize_loudness: true,
                target_lufs: -14.0,
                max_speedup: None,
                normalize_per_clip: true,
                clip_fade_ms: 999,
                ..Default::default()
            },
        )
        .unwrap();
        assert!(ok_filter.contains("d=0.200"));

        let bad_lufs = prepare_dub_export_filter(
            &[entry],
            2.0,
            &DubExportFilterConfig {
                smart_placement: false,
                normalize_loudness: true,
                target_lufs: -90.0,
                max_speedup: None,
                normalize_per_clip: false,
                clip_fade_ms: 10,
                ..Default::default()
            },
        );
        assert!(bad_lufs.is_err());

        let mut missing_cmd = background_command("__visiglot_nonexistent_ffmpeg_binary__");
        assert!(run_ffmpeg_export_command(&mut missing_cmd, "FFmpeg audio export failed").is_err());

        let nested_out = dir.path().join("nested").join("dub.mp3");
        let prepared = prepare_dub_export_job(
            &nested_out.to_string_lossy(),
            &[],
            Some(3.5),
            "Cannot export",
            &DubExportFilterConfig {
                smart_placement: false,
                normalize_loudness: false,
                target_lufs: -16.0,
                max_speedup: None,
                normalize_per_clip: false,
                clip_fade_ms: 0,
                ..Default::default()
            },
        )
        .unwrap();
        assert!(nested_out.parent().unwrap().is_dir());
        assert!((prepared.total_duration - 3.5).abs() < 0.001);
        assert!(prepared.filter.contains("atrim=duration=3.500"));

        assert_eq!(validate_optional_max_speedup(Some(6.5)).unwrap(), Some(6.5));
        assert!(validate_optional_max_speedup(Some(0.5)).is_err());

        // Smart placement should look ahead past un-dubbed subtitle rows to the next dubbed row
        let clip_a = dir.path().join("a.wav");
        let clip_c = dir.path().join("c.wav");
        std::fs::write(&clip_a, b"RIFF").unwrap();
        std::fs::write(&clip_c, b"RIFF").unwrap();

        let mut row1 = SubtitleEntry::new(
            1,
            "00:00:00,000".into(),
            "00:00:01,000".into(),
            0,
            1000,
            "a".into(),
        );
        row1.audio_file = Some(clip_a.to_string_lossy().to_string());
        row1.audio_duration = Some(1.5);

        let row2_empty = SubtitleEntry::new(
            2,
            "00:00:01,200".into(),
            "00:00:02,000".into(),
            1200,
            2000,
            "[music]".into(),
        );

        let mut row3 = SubtitleEntry::new(
            3,
            "00:00:03,500".into(),
            "00:00:04,500".into(),
            3500,
            4500,
            "c".into(),
        );
        row3.audio_file = Some(clip_c.to_string_lossy().to_string());
        row3.audio_duration = Some(1.0);

        let collected = collect_export_clips(&[row1, row2_empty, row3], 6.0, true).unwrap();
        assert_eq!(collected.len(), 2);
        assert!((collected[0].slot_duration - 3.5).abs() < 0.01);
        assert!((collected[1].slot_duration - 2.5).abs() < 0.01);
    }

    #[test]
    fn read_dubbing_audio_data_url_validates_inputs_and_mime_types() {
        assert_eq!(
            read_dubbing_audio_data_url("   ".to_string()).unwrap_err(),
            "Audio path is empty"
        );

        let dir = tempfile::tempdir().unwrap();
        let dir_err =
            read_dubbing_audio_data_url(dir.path().to_string_lossy().to_string()).unwrap_err();
        assert!(dir_err.contains("Path is not a file"));

        let cases = [
            ("clip.wav", "audio/wav"),
            ("clip.OGG", "audio/ogg"),
            ("clip.flac", "audio/flac"),
            ("clip.m4a", "audio/mp4"),
            ("clip.aac", "audio/mp4"),
            ("clip.webm", "audio/webm"),
            ("clip.mp3", "audio/mpeg"),
            ("clip.bin", "audio/mpeg"),
        ];
        for (name, expected_mime) in cases {
            let file_path = dir.path().join(name);
            std::fs::write(&file_path, b"AB").unwrap();
            let data_url =
                read_dubbing_audio_data_url(file_path.to_string_lossy().to_string()).unwrap();
            assert_eq!(data_url, format!("data:{expected_mime};base64,QUI="));
        }
    }

    #[test]
    fn normalize_audio_ref_key_normalizes_separators_and_prefixes() {
        let key = normalize_audio_ref_key(Path::new(r"\\?\C:\Temp\Audio\Clip.WAV"));
        if cfg!(windows) {
            assert_eq!(key, "c:/temp/audio/clip.wav");
        } else {
            assert_eq!(key, "//?/C:/Temp/Audio/Clip.WAV".replace("//?/", ""));
        }
    }

    #[test]
    fn build_audio_export_filter_handles_empty_concat_and_overlapping_mix() {
        let default_opts = AudioExportFilterOptions {
            target_lufs: None,
            max_speedup: None,
            normalize_per_clip: false,
            clip_fade_ms: 0,
        };

        assert_eq!(
            build_audio_export_filter_with_config(&[], 2.5, default_opts),
            "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=2.500,asetpts=PTS-STARTPTS[out]"
        );

        let concat_clips = [AudioExportClip {
            audio_path: PathBuf::from(r"C:\tmp\a.wav"),
            start: 0.5,
            slot_duration: 1.0,
            audio_duration: 0.8,
        }];
        let concat_filter = build_audio_export_filter_with_config(&concat_clips, 2.5, default_opts);
        assert_eq!(
            concat_filter,
            "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=0.500,asetpts=PTS-STARTPTS[gap0];\
amovie=filename=C\\\\:/tmp/a.wav,aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,apad,atrim=duration=1.000,asetpts=PTS-STARTPTS[clip1];\
anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=1.000,asetpts=PTS-STARTPTS[tail2];\
[gap0][clip1][tail2]concat=n=3:v=0:a=1,atrim=duration=2.500,asetpts=PTS-STARTPTS[out]"
        );

        let mix_clips = [
            AudioExportClip {
                audio_path: PathBuf::from("one.wav"),
                start: 0.0,
                slot_duration: 1.5,
                audio_duration: 1.5,
            },
            AudioExportClip {
                audio_path: PathBuf::from("two.wav"),
                start: 0.5,
                slot_duration: 1.0,
                audio_duration: 1.0,
            },
        ];
        let mix_filter = build_audio_export_filter_with_config(&mix_clips, 3.0, default_opts);
        assert_eq!(
            mix_filter,
            "anullsrc=channel_layout=mono:sample_rate=48000,atrim=duration=3.000,asetpts=PTS-STARTPTS[base];\
amovie=filename=one.wav,aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,atrim=duration=1.500,asetpts=PTS-STARTPTS,adelay=0|0[a0];\
amovie=filename=two.wav,aresample=48000,aformat=sample_rates=48000:channel_layouts=mono,atrim=duration=1.000,asetpts=PTS-STARTPTS,adelay=500|500[a1];\
[base][a0][a1]amix=inputs=3:duration=first:dropout_transition=0:normalize=0,atrim=duration=3.000,alimiter=limit=0.95[out]"
        );
    }

    #[test]
    fn export_audio_blocking_exports_wav_and_mp3_via_pipe() {
        let dir = tempfile::tempdir().unwrap();
        let clip_wav = dir.path().join("clip.wav");
        let sr = 24_000;
        let samples: Vec<f32> = (0..sr)
            .map(|i| 0.2 * (std::f32::consts::TAU * 330.0 * (i as f32 / sr as f32)).sin())
            .collect();
        std::fs::write(
            &clip_wav,
            crate::audio::encode_mono_s16le_wav_from_f32(&samples, sr).unwrap(),
        )
        .unwrap();

        let mut entry = SubtitleEntry::new(
            1,
            "00:00:00,200".into(),
            "00:00:01,500".into(),
            200,
            1500,
            "src".into(),
        );
        entry.translated_text = "pl".into();
        entry.is_translated = true;
        entry.audio_file = Some(clip_wav.to_string_lossy().to_string());
        entry.audio_duration = Some(1.0);

        let out_wav = dir.path().join("out.wav");
        export_audio_blocking(
            None,
            ExportDubbedAudioRequest {
                path: out_wav.to_string_lossy().to_string(),
                entries: vec![entry.clone()],
                filter: DubExportFilterConfig::default(),
            },
        )
        .unwrap();
        let wav_bytes = std::fs::read(&out_wav).unwrap();
        let (decoded, out_sr) = crate::audio::decode_wav_to_mono_samples(&wav_bytes).unwrap();
        assert_eq!(out_sr, 48_000);
        assert_eq!(decoded.len(), 48_000 * 1500 / 1000);

        if background_command("ffmpeg")
            .arg("-version")
            .output()
            .is_ok()
        {
            let out_mp3 = dir.path().join("out.mp3");
            export_audio_blocking(
                None,
                ExportDubbedAudioRequest {
                    path: out_mp3.to_string_lossy().to_string(),
                    entries: vec![entry],
                    filter: DubExportFilterConfig::default(),
                },
            )
            .unwrap();
            let mp3_meta = std::fs::metadata(&out_mp3).unwrap();
            assert!(
                mp3_meta.len() > 5_000,
                "Expected non-empty piped MP3 output"
            );
        }
    }

    #[test]
    fn cosine_similarity_handles_identical_orthogonal_and_mismatch() {
        let a = [0.6_f32, 0.8_f32];
        let b = [0.6_f32, 0.8_f32];
        let c = [-0.8_f32, 0.6_f32];
        assert!((cosine_similarity_f32(&a, &b).unwrap() - 1.0).abs() < 1e-5);
        assert!(cosine_similarity_f32(&a, &c).unwrap().abs() < 1e-5);
        assert!(cosine_similarity_f32(&a, &[1.0]).is_err());
    }
}
