use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU8, Ordering};

use serde::Serialize;
use tauri::Emitter;

use crate::{
    audio,
    runtime_utils::background_command,
    subtitles::{
        FfmpegExtractor,
        models::{
            DubExportFilterConfig, ExportDubbedAudioRequest, ExportDubbedVideoRequest,
            MediaFileProbeResult, SubtitleEntry,
        },
    },
    time_utils::{export_time_to_seconds, parse_timestamp_seconds},
    tts::postprocess::postprocess_generated_entry_with_options,
};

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

pub(super) fn append_audio_codec_and_output(
    command: &mut std::process::Command,
    output_path: &Path,
) {
    let output_str = output_path.to_string_lossy();
    let (codec, bitrate) = audio_codec_args_for_path(&output_str);
    command.arg("-c:a").arg(codec);
    if let Some(bitrate) = bitrate {
        command.arg("-b:a").arg(bitrate);
    }
    command.arg(output_path);
}

pub(super) fn ensure_export_parent_dir(path: &str) -> Result<(), String> {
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
pub(super) struct PreparedDubExport {
    pub(super) total_duration: f32,
    pub(super) filter: String,
}

#[allow(dead_code)]
pub(super) fn prepare_dub_export_job(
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
pub(super) fn prepare_dub_export_filter(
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

pub(super) fn run_ffmpeg_export_command(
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

pub(super) fn export_audio_blocking(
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

pub(super) fn fit_row_audio_to_slot_blocking(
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

pub(super) fn export_video_blocking(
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
