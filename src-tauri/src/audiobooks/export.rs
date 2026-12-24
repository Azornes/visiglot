use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::Emitter;
use tempfile::tempdir;

use crate::audio::{probe_duration, write_pcm_s16le_wav};
use crate::runtime_utils::background_command;

use super::models::{
    AudiobookExportProgressEvent, AudiobookExportRequest, AudiobookExportResult, AudiobookMetadata,
};

#[derive(Default, Clone)]
pub struct AudiobookExportCancel(pub Arc<AtomicBool>);

impl AudiobookExportCancel {
    pub fn reset(&self) {
        self.0.store(false, Ordering::Release);
    }

    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}

#[derive(Debug, Clone)]
pub(crate) struct ChapterMarker {
    pub title: String,
    pub start_ms: u64,
    pub end_ms: u64,
}

fn emit_progress(
    app: &tauri::AppHandle,
    stage: &str,
    current: usize,
    total: usize,
    progress: f32,
    message: &str,
) {
    let _ = app.emit(
        "audiobook-export-progress",
        AudiobookExportProgressEvent {
            stage: stage.to_string(),
            current,
            total,
            progress: progress.clamp(0.0, 1.0),
            message: message.to_string(),
        },
    );
}

pub(crate) fn escape_ffmetadata_value(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '=' | ';' | '#' | '\\' => {
                out.push('\\');
                out.push(ch);
            }
            '\r' => {}
            '\n' => out.push_str("\\\n"),
            other => out.push(other),
        }
    }
    out
}

pub(crate) fn escape_concat_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace('\'', "'\\''")
}

pub(crate) fn build_ffmetadata(
    meta: &AudiobookMetadata,
    chapters: &[ChapterMarker],
    include_chapters: bool,
) -> String {
    let mut out = String::from(";FFMETADATA1\n");
    let push_tag = |buf: &mut String, key: &str, val: &str| {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            buf.push_str(key);
            buf.push('=');
            buf.push_str(&escape_ffmetadata_value(trimmed));
            buf.push('\n');
        }
    };

    push_tag(&mut out, "title", &meta.title);
    push_tag(&mut out, "album", &meta.title);
    push_tag(&mut out, "artist", &meta.author);
    push_tag(&mut out, "album_artist", &meta.author);
    push_tag(&mut out, "composer", &meta.narrator);
    push_tag(&mut out, "date", &meta.year);
    push_tag(&mut out, "genre", &meta.genre);
    push_tag(&mut out, "comment", &meta.description);
    push_tag(&mut out, "publisher", &meta.publisher);

    if include_chapters {
        for ch in chapters {
            if ch.end_ms <= ch.start_ms {
                continue;
            }
            out.push_str("\n[CHAPTER]\nTIMEBASE=1/1000\n");
            out.push_str(&format!("START={}\nEND={}\n", ch.start_ms, ch.end_ms));
            push_tag(&mut out, "title", &ch.title);
        }
    }

    out
}

pub(crate) fn validate_target_lufs(raw: f32) -> Result<f32, String> {
    if !raw.is_finite() || !(-36.0..=-5.0).contains(&raw) {
        return Err("Target LUFS must be between -36.0 and -5.0".to_string());
    }
    Ok(raw)
}

fn ensure_silence_wav(
    cache: &mut HashMap<u32, PathBuf>,
    dir: &Path,
    duration_ms: u32,
    sample_rate: u32,
    channels: u16,
) -> Result<Option<PathBuf>, String> {
    if duration_ms == 0 {
        return Ok(None);
    }
    if let Some(existing) = cache.get(&duration_ms) {
        return Ok(Some(existing.clone()));
    }
    let frame_count = ((sample_rate as u64) * (duration_ms as u64) / 1000) as usize;
    if frame_count == 0 {
        return Ok(None);
    }
    let path = dir.join(format!("silence_{duration_ms}ms.wav"));
    if channels == 1 {
        let pcm = vec![0u8; frame_count * 2];
        write_pcm_s16le_wav(&pcm, sample_rate, &path).map_err(|e| e.to_string())?;
    } else {
        let mut spec = hound::WavSpec {
            channels,
            sample_rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        spec.channels = channels;
        let mut writer =
            hound::WavWriter::create(&path, spec).map_err(|e| format!("Silence WAV error: {e}"))?;
        for _ in 0..(frame_count * channels as usize) {
            writer
                .write_sample(0_i16)
                .map_err(|e| format!("Silence WAV write error: {e}"))?;
        }
        writer
            .finalize()
            .map_err(|e| format!("Silence WAV finalize error: {e}"))?;
    }
    cache.insert(duration_ms, path.clone());
    Ok(Some(path))
}

fn normalize_clip_to_wav(
    src: &Path,
    dst: &Path,
    sample_rate: u32,
    channels: u16,
) -> Result<f32, String> {
    let output = background_command("ffmpeg")
        .arg("-y")
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-i")
        .arg(src)
        .arg("-ar")
        .arg(sample_rate.to_string())
        .arg("-ac")
        .arg(channels.to_string())
        .arg("-c:a")
        .arg("pcm_s16le")
        .arg(dst)
        .output()
        .map_err(|e| format!("Failed to invoke ffmpeg: {e}"))?;

    if !output.status.success() {
        return Err(format!(
            "FFmpeg failed normalizing clip {}: {}",
            src.display(),
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    probe_duration(dst).map_err(|e| format!("Failed probing normalized clip duration: {e}"))
}

pub(crate) struct FinalEncodeArgs<'a> {
    pub concat_path: &'a Path,
    pub metadata_path: &'a Path,
    pub cover_path: Option<&'a Path>,
    pub output_path: &'a Path,
    pub format: &'a str,
    pub bitrate_kbps: u32,
    pub sample_rate: u32,
    pub normalize_loudness: bool,
    pub target_lufs: f32,
    pub loudnorm_filter: Option<&'a str>,
    pub music_path: Option<&'a Path>,
    pub music_volume: f32,
    pub music_duck_pct: f32,
    pub ass_path: Option<&'a Path>,
    pub total_duration_sec: f32,
}

struct ReadyChapter<'a> {
    title: &'a str,
    pause_ms: u32,
    clips: Vec<(PathBuf, u32, String)>,
}

fn escape_ffmpeg_filter_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .replace(':', "\\:")
        .replace('\'', "\\'")
}

fn parse_loudnorm_stats(stderr: &str) -> Option<(String, String, String, String, String)> {
    let start = stderr.rfind('{')?;
    let end = stderr[start..].find('}')? + start + 1;
    let json: serde_json::Value = serde_json::from_str(&stderr[start..end]).ok()?;
    let get = |k: &str| json.get(k).and_then(|v| v.as_str()).map(ToOwned::to_owned);
    Some((
        get("input_i")?,
        get("input_tp")?,
        get("input_lra")?,
        get("input_thresh")?,
        get("target_offset")?,
    ))
}

fn measure_two_pass_loudnorm(concat_path: &Path, target_lufs: f32) -> Option<String> {
    let first_pass = background_command("ffmpeg")
        .args([
            "-hide_banner",
            "-nostats",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
        ])
        .arg(concat_path)
        .args([
            "-af",
            &format!("loudnorm=I={target_lufs:.1}:TP=-1.5:LRA=11:print_format=json"),
            "-f",
            "null",
            "-",
        ])
        .output()
        .ok()?;
    if !first_pass.status.success() {
        return None;
    }
    let stderr = String::from_utf8_lossy(&first_pass.stderr);
    let (ii, itp, ilra, ithresh, offset) = parse_loudnorm_stats(&stderr)?;
    Some(format!(
        "loudnorm=I={target_lufs:.1}:TP=-1.5:LRA=11:measured_I={ii}:measured_TP={itp}:measured_LRA={ilra}:measured_thresh={ithresh}:offset={offset}:linear=true"
    ))
}

fn ass_timestamp(ms: u64) -> String {
    let total_cs = ms / 10;
    let cs = total_cs % 100;
    let total_s = total_cs / 100;
    let s = total_s % 60;
    let total_m = total_s / 60;
    let m = total_m % 60;
    let h = total_m / 60;
    format!("{h}:{m:02}:{s:02}.{cs:02}")
}

fn escape_ass_text(raw: &str) -> String {
    raw.replace('\r', "")
        .replace('\n', "\\N")
        .replace('{', "(")
        .replace('}', ")")
}

fn build_video_book_ass(
    title: &str,
    entries: &[(u64, u64, String, String)],
) -> String {
    let mut out = String::from(
        "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nWrapStyle: 0\n\n\
         [V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n\
         Style: Body,Arial,36,&H00F2F4F8,&H000000FF,&H00121620,&H64000000,0,0,0,0,100,100,0,0,1,2,1,5,80,80,70,1\n\
         Style: Chapter,Arial,22,&H0093C5FD,&H000000FF,&H00121620,&H64000000,1,0,0,0,100,100,0,0,1,1,0,8,60,60,36,1\n\n\
         [Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n",
    );
    let safe_title = escape_ass_text(title);
    for (start_ms, end_ms, ch_title, text) in entries {
        if *end_ms <= *start_ms {
            continue;
        }
        let s = ass_timestamp(*start_ms);
        let e = ass_timestamp(*end_ms);
        let header = if ch_title.trim().is_empty() {
            safe_title.clone()
        } else {
            escape_ass_text(ch_title)
        };
        out.push_str(&format!("Dialogue: 0,{s},{e},Chapter,,0,0,0,,{header}\n"));
        out.push_str(&format!(
            "Dialogue: 0,{s},{e},Body,,0,0,0,,{}\n",
            escape_ass_text(text)
        ));
    }
    out
}

pub(crate) fn normalize_export_format_ext(raw: &str) -> Result<&'static str, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "m4b" => Ok("m4b"),
        "mp3" => Ok("mp3"),
        "opus" => Ok("opus"),
        "flac" => Ok("flac"),
        "wav" => Ok("wav"),
        "mp4" => Ok("mp4"),
        other => Err(format!(
            "Unsupported audiobook export format '{other}'. Supported: m4b, mp3, opus, flac, wav, mp4."
        )),
    }
}

pub(crate) fn build_final_ffmpeg_args(spec: &FinalEncodeArgs<'_>) -> Vec<String> {
    let is_video_book = spec.format == "mp4";
    let mut args = vec![
        "-y".to_string(),
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-f".to_string(),
        "concat".to_string(),
        "-safe".to_string(),
        "0".to_string(),
        "-i".to_string(),
        spec.concat_path.to_string_lossy().to_string(),
        "-i".to_string(),
        spec.metadata_path.to_string_lossy().to_string(),
    ];

    let supports_cover = matches!(spec.format, "m4b" | "mp3" | "flac");
    let attached_cover = if supports_cover { spec.cover_path } else { None };
    let mut next_input_idx = 2usize;

    let cover_input_idx = attached_cover.map(|cover| {
        let idx = next_input_idx;
        args.push("-i".to_string());
        args.push(cover.to_string_lossy().to_string());
        next_input_idx += 1;
        idx
    });

    let music_input_idx = spec.music_path.map(|music| {
        let idx = next_input_idx;
        args.push("-stream_loop".to_string());
        args.push("-1".to_string());
        args.push("-i".to_string());
        args.push(music.to_string_lossy().to_string());
        next_input_idx += 1;
        idx
    });

    let video_bg_idx = if is_video_book {
        let idx = next_input_idx;
        args.push("-f".to_string());
        args.push("lavfi".to_string());
        args.push("-i".to_string());
        let dur = spec.total_duration_sec.max(1.0);
        args.push(format!("color=c=0x0f141e:s=1280x720:r=2:d={dur:.2}"));
        idx
    } else {
        0
    };

    let voice_filter = if spec.normalize_loudness {
        Some(
            spec.loudnorm_filter
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("loudnorm=I={:.1}:TP=-1.5:LRA=11", spec.target_lufs)),
        )
    } else {
        None
    };

    if let Some(m_idx) = music_input_idx {
        let vol = spec.music_volume.clamp(0.0, 1.5);
        let duck_ratio = (1.0 + (spec.music_duck_pct.clamp(0.0, 95.0) / 100.0) * 9.0).clamp(1.0, 10.0);
        let voice_chain = if let Some(ref vf) = voice_filter {
            format!("[0:a]{vf},asplit=2[vmain][vsc];")
        } else {
            "[0:a]asplit=2[vmain][vsc];".to_string()
        };
        let fade_out_start = (spec.total_duration_sec - 2.0).max(0.0);
        let fg = format!(
            "{voice_chain}[{m_idx}:a]volume={vol:.3},afade=t=in:st=0:d=1.0,afade=t=out:st={fade_out_start:.2}:d=2.0[bgraw];\
             [bgraw][vsc]sidechaincompress=threshold=0.03:ratio={duck_ratio:.2}:attack=120:release=600[bgduck];\
             [vmain][bgduck]amix=inputs=2:duration=first:normalize=0[aout]"
        );
        args.push("-filter_complex".to_string());
        args.push(fg);
        args.push("-map".to_string());
        args.push("[aout]".to_string());
    } else {
        args.push("-map".to_string());
        args.push("0:a".to_string());
        if let Some(vf) = voice_filter {
            args.push("-af".to_string());
            args.push(vf);
        }
    }

    args.push("-map_metadata".to_string());
    args.push("1".to_string());
    if matches!(spec.format, "m4b" | "mp3" | "opus" | "flac" | "mp4") {
        args.push("-map_chapters".to_string());
        args.push("1".to_string());
    }

    if let (Some(c_idx), Some(cover)) = (cover_input_idx, attached_cover) {
        let ext = cover
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg")
            .to_ascii_lowercase();
        let vcodec = if ext == "png" { "png" } else { "mjpeg" };
        args.push("-map".to_string());
        args.push(format!("{c_idx}:v"));
        args.push("-c:v".to_string());
        args.push(vcodec.to_string());
        args.push("-disposition:v:0".to_string());
        args.push("attached_pic".to_string());
    }

    if is_video_book {
        args.push("-map".to_string());
        args.push(format!("{video_bg_idx}:v"));
        if let Some(ass) = spec.ass_path {
            args.push("-vf".to_string());
            args.push(format!("subtitles='{}'", escape_ffmpeg_filter_path(ass)));
        }
        args.extend([
            "-c:v".to_string(),
            "libx264".to_string(),
            "-preset".to_string(),
            "veryfast".to_string(),
            "-tune".to_string(),
            "stillimage".to_string(),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-shortest".to_string(),
        ]);
    }

    args.push("-ar".to_string());
    args.push(spec.sample_rate.to_string());

    match spec.format {
        "m4b" => {
            args.extend([
                "-c:a".to_string(),
                "aac".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
                "-movflags".to_string(),
                "+faststart".to_string(),
                "-f".to_string(),
                "ipod".to_string(),
            ]);
        }
        "mp4" => {
            args.extend([
                "-c:a".to_string(),
                "aac".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
                "-movflags".to_string(),
                "+faststart".to_string(),
            ]);
        }
        "mp3" => {
            args.extend([
                "-c:a".to_string(),
                "libmp3lame".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
                "-id3v2_version".to_string(),
                "3".to_string(),
            ]);
        }
        "opus" => {
            args.extend([
                "-c:a".to_string(),
                "libopus".to_string(),
                "-b:a".to_string(),
                format!("{}k", spec.bitrate_kbps),
            ]);
        }
        "flac" => {
            args.extend(["-c:a".to_string(), "flac".to_string()]);
        }
        "wav" => {
            args.extend(["-c:a".to_string(), "pcm_s16le".to_string()]);
        }
        _ => {}
    }

    args.push(spec.output_path.to_string_lossy().to_string());
    args
}

pub(crate) fn export_audiobook_sync(
    app: &tauri::AppHandle,
    cancel_flag: &AudiobookExportCancel,
    request: AudiobookExportRequest,
) -> Result<AudiobookExportResult, String> {
    export_audiobook_core(cancel_flag, request, |stage, current, total, progress, msg| {
        emit_progress(app, stage, current, total, progress, msg);
    })
}

pub(crate) fn export_audiobook_core<F>(
    cancel_flag: &AudiobookExportCancel,
    request: AudiobookExportRequest,
    mut on_progress: F,
) -> Result<AudiobookExportResult, String>
where
    F: FnMut(&str, usize, usize, f32, &str),
{
    cancel_flag.reset();
    let format = normalize_export_format_ext(&request.format)?;
    let target_lufs = validate_target_lufs(request.target_lufs)?;
    let default_sr = match format {
        "opus" | "mp4" => 48_000,
        _ => 24_000,
    };
    let sample_rate = request.sample_rate.unwrap_or(default_sr).clamp(16_000, 48_000);
    let channels: u16 = if request.mono.unwrap_or(true) { 1 } else { 2 };
    let bitrate_kbps = request
        .bitrate_kbps
        .unwrap_or(match format {
            "opus" => 48,
            "m4b" => 64,
            _ => 128,
        })
        .clamp(24, 320);

    let output_path = PathBuf::from(request.output_path.trim());
    if request.output_path.trim().is_empty() {
        return Err("Output path is empty".to_string());
    }
    if let Some(parent) = output_path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|e| format!("Cannot create output directory: {e}"))?;
    }

    // Collect included chapters with at least one existing audio segment
    let mut ready_chapters: Vec<ReadyChapter<'_>> = Vec::new();
    let mut total_segments = 0usize;
    for ch in &request.project.chapters {
        if !ch.included {
            continue;
        }
        let mut clips = Vec::new();
        for seg in &ch.segments {
            if let Some(p) = seg.audio_file.as_deref() {
                let pb = PathBuf::from(p.trim());
                if !p.trim().is_empty() && pb.is_file() {
                    clips.push((pb, seg.pause_after_ms, seg.text.clone()));
                }
            }
        }
        if !clips.is_empty() {
            total_segments += clips.len();
            ready_chapters.push(ReadyChapter {
                title: ch.title.as_str(),
                pause_ms: ch.pause_after_ms,
                clips,
            });
        }
    }

    if total_segments == 0 {
        return Err("No generated audio segments found in included chapters".to_string());
    }

    let work_dir = tempdir().map_err(|e| format!("Cannot create export temp directory: {e}"))?;

    // Flatten jobs so we can normalize clips in parallel across CPU cores while preserving order.
    let mut flat_jobs: Vec<(usize, &Path, PathBuf)> = Vec::with_capacity(total_segments);
    let mut seq = 0usize;
    for chapter in &ready_chapters {
        for (clip_path, _, _) in &chapter.clips {
            seq += 1;
            let dst = work_dir.path().join(format!("seg_{seq:05}.wav"));
            flat_jobs.push((seq - 1, clip_path.as_path(), dst));
        }
    }

    on_progress(
        "preparing",
        0,
        total_segments,
        0.04,
        &format!("Normalizing {total_segments} segments in parallel..."),
    );

    let worker_count = std::thread::available_parallelism()
        .map(|n| n.get().clamp(1, 4))
        .unwrap_or(2)
        .min(flat_jobs.len().max(1));

    let next_job_idx = std::sync::atomic::AtomicUsize::new(0);
    let completed_count = std::sync::atomic::AtomicUsize::new(0);
    let durations_ms = vec![0u64; total_segments];
    let durations_mutex = std::sync::Mutex::new(durations_ms);
    let first_error: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

    std::thread::scope(|scope| {
        let jobs_ref = &flat_jobs;
        let next_ref = &next_job_idx;
        let done_ref = &completed_count;
        let dur_ref = &durations_mutex;
        let err_ref = &first_error;

        let handles: Vec<_> = (0..worker_count)
            .map(|_| {
                scope.spawn(move || loop {
                    if cancel_flag.is_cancelled() {
                        return;
                    }
                    if err_ref.lock().is_ok_and(|g| g.is_some()) {
                        return;
                    }
                    let idx = next_ref.fetch_add(1, Ordering::AcqRel);
                    let Some((slot, src, dst)) = jobs_ref.get(idx) else {
                        return;
                    };
                    match normalize_clip_to_wav(src, dst, sample_rate, channels) {
                        Ok(dur_sec) => {
                            let ms = (dur_sec.max(0.0) * 1000.0).round() as u64;
                            if let Ok(mut guard) = dur_ref.lock() {
                                guard[*slot] = ms;
                            }
                            done_ref.fetch_add(1, Ordering::AcqRel);
                        }
                        Err(err) => {
                            if let Ok(mut guard) = err_ref.lock()
                                && guard.is_none()
                            {
                                *guard = Some(err);
                            }
                            return;
                        }
                    }
                })
            })
            .collect();

        for h in handles {
            let _ = h.join();
        }
    });

    if cancel_flag.is_cancelled() {
        on_progress("cancelled", completed_count.load(Ordering::Acquire), total_segments, 0.0, "Export cancelled");
        return Err("Export cancelled".to_string());
    }
    if let Some(err) = first_error.into_inner().ok().flatten() {
        on_progress("failed", completed_count.load(Ordering::Acquire), total_segments, 0.0, &err);
        return Err(err);
    }

    let measured_durations = durations_mutex
        .into_inner()
        .map_err(|_| "Failed collecting normalized clip durations".to_string())?;

    on_progress(
        "preparing",
        total_segments,
        total_segments,
        0.62,
        "Assembling chapters and silence intervals...",
    );

    let mut silence_cache: HashMap<u32, PathBuf> = HashMap::new();
    let mut concat_lines: Vec<String> = Vec::new();
    let mut markers: Vec<ChapterMarker> = Vec::new();
    let mut ass_entries: Vec<(u64, u64, String, String)> = Vec::new();
    let mut cursor_ms: u64 = 0;
    let mut flat_idx = 0usize;

    for (ch_idx, chapter) in ready_chapters.iter().enumerate() {
        let ch_start_ms = cursor_ms;
        for (seg_idx, (_, seg_pause_ms, seg_text)) in chapter.clips.iter().enumerate() {
            let (_, _, wav_path) = &flat_jobs[flat_idx];
            let dur_ms = measured_durations[flat_idx];
            flat_idx += 1;

            let seg_start_ms = cursor_ms;
            concat_lines.push(format!("file '{}'", escape_concat_path(wav_path)));
            cursor_ms += dur_ms;
            ass_entries.push((
                seg_start_ms,
                cursor_ms,
                chapter.title.to_string(),
                seg_text.clone(),
            ));

            let is_last_in_chapter = seg_idx + 1 == chapter.clips.len();
            let is_last_chapter = ch_idx + 1 == ready_chapters.len();
            let pause_ms = if is_last_in_chapter {
                if is_last_chapter { 0 } else { chapter.pause_ms }
            } else {
                *seg_pause_ms
            };

            if let Some(sil_path) =
                ensure_silence_wav(&mut silence_cache, work_dir.path(), pause_ms, sample_rate, channels)?
            {
                concat_lines.push(format!("file '{}'", escape_concat_path(&sil_path)));
                cursor_ms += pause_ms as u64;
            }
        }

        markers.push(ChapterMarker {
            title: chapter.title.to_string(),
            start_ms: ch_start_ms,
            end_ms: cursor_ms,
        });
    }

    if cancel_flag.is_cancelled() {
        return Err("Export cancelled".to_string());
    }

    let concat_path = work_dir.path().join("concat.txt");
    let mut concat_file =
        fs::File::create(&concat_path).map_err(|e| format!("Cannot create concat list: {e}"))?;
    concat_file
        .write_all(concat_lines.join("\n").as_bytes())
        .map_err(|e| format!("Cannot write concat list: {e}"))?;

    let metadata_path = work_dir.path().join("ffmetadata.txt");
    let meta_text = build_ffmetadata(&request.project.metadata, &markers, request.include_chapters);
    fs::write(&metadata_path, meta_text)
        .map_err(|e| format!("Cannot write FFmpeg metadata file: {e}"))?;

    let ass_path = if format == "mp4" {
        let p = work_dir.path().join("videobook.ass");
        let ass_content = build_video_book_ass(&request.project.metadata.title, &ass_entries);
        fs::write(&p, ass_content).map_err(|e| format!("Cannot write Video Book ASS file: {e}"))?;
        Some(p)
    } else {
        None
    };

    let loudnorm_filter = if request.normalize_loudness {
        on_progress(
            "analyzing",
            total_segments,
            total_segments,
            0.72,
            "Measuring loudness (EBU R128 pass 1/2)...",
        );
        measure_two_pass_loudnorm(&concat_path, target_lufs)
    } else {
        None
    };

    let cover_path = if request.include_cover {
        request
            .project
            .metadata
            .cover_path
            .as_deref()
            .map(PathBuf::from)
            .filter(|p| p.is_file())
    } else {
        None
    };

    let music_path = request
        .background_music_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_file());

    let total_duration_seconds = cursor_ms as f32 / 1000.0;

    on_progress(
        "encoding",
        total_segments,
        total_segments,
        0.86,
        &format!("Encoding {} audiobook...", format.to_ascii_uppercase()),
    );

    let args = build_final_ffmpeg_args(&FinalEncodeArgs {
        concat_path: &concat_path,
        metadata_path: &metadata_path,
        cover_path: cover_path.as_deref(),
        output_path: &output_path,
        format,
        bitrate_kbps,
        sample_rate,
        normalize_loudness: request.normalize_loudness,
        target_lufs,
        loudnorm_filter: loudnorm_filter.as_deref(),
        music_path: music_path.as_deref(),
        music_volume: request.music_volume,
        music_duck_pct: request.music_duck_pct,
        ass_path: ass_path.as_deref(),
        total_duration_sec: total_duration_seconds,
    });

    let output = background_command("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg encoder: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        on_progress("failed", total_segments, total_segments, 0.0, &stderr);
        return Err(format!("FFmpeg audiobook export failed: {stderr}"));
    }

    let file_size_bytes = fs::metadata(&output_path).map(|m| m.len()).unwrap_or(0);

    on_progress(
        "completed",
        total_segments,
        total_segments,
        1.0,
        "Audiobook export completed",
    );

    Ok(AudiobookExportResult {
        output_path: output_path.to_string_lossy().to_string(),
        format: format.to_string(),
        chapter_count: ready_chapters.len(),
        segment_count: total_segments,
        total_duration_seconds,
        file_size_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audiobooks::models::{AudiobookChapter, AudiobookProject, AudiobookSegment};

    #[test]
    fn escapes_ffmetadata_and_builds_chapters() {
        let meta = AudiobookMetadata {
            title: "Book = #1".to_string(),
            author: "Jan; Nowak".to_string(),
            narrator: "Voice\\Pro".to_string(),
            ..Default::default()
        };
        let chapters = vec![ChapterMarker {
            title: "Prolog".to_string(),
            start_ms: 0,
            end_ms: 12_340,
        }];
        let rendered = build_ffmetadata(&meta, &chapters, true);
        assert!(rendered.contains("title=Book \\= \\#1"));
        assert!(rendered.contains("artist=Jan\\; Nowak"));
        assert!(rendered.contains("composer=Voice\\\\Pro"));
        assert!(rendered.contains("[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=12340\ntitle=Prolog"));
    }

    #[test]
    fn builds_m4b_and_opus_ffmpeg_args_properly() {
        let m4b_args = build_final_ffmpeg_args(&FinalEncodeArgs {
            concat_path: Path::new("concat.txt"),
            metadata_path: Path::new("meta.txt"),
            cover_path: Some(Path::new("cover.jpg")),
            output_path: Path::new("book.m4b"),
            format: "m4b",
            bitrate_kbps: 64,
            sample_rate: 24_000,
            normalize_loudness: true,
            target_lufs: -16.0,
            loudnorm_filter: None,
            music_path: None,
            music_volume: 0.18,
            music_duck_pct: 60.0,
            ass_path: None,
            total_duration_sec: 12.0,
        });
        assert!(m4b_args.contains(&"ipod".to_string()));
        assert!(m4b_args.contains(&"attached_pic".to_string()));
        assert!(m4b_args.iter().any(|a| a.starts_with("loudnorm=I=-16.0")));

        let opus_args = build_final_ffmpeg_args(&FinalEncodeArgs {
            concat_path: Path::new("concat.txt"),
            metadata_path: Path::new("meta.txt"),
            cover_path: Some(Path::new("cover.jpg")),
            output_path: Path::new("book.opus"),
            format: "opus",
            bitrate_kbps: 48,
            sample_rate: 48_000,
            normalize_loudness: false,
            target_lufs: -16.0,
            loudnorm_filter: None,
            music_path: Some(Path::new("bgm.mp3")),
            music_volume: 0.2,
            music_duck_pct: 70.0,
            ass_path: None,
            total_duration_sec: 20.0,
        });
        assert!(opus_args.contains(&"libopus".to_string()));
        assert!(!opus_args.contains(&"attached_pic".to_string()));
        assert!(opus_args.iter().any(|a| a.contains("sidechaincompress")));
    }

    #[test]
    fn parses_loudnorm_json_and_builds_video_book_ass() {
        let sample = r#"Parsed_loudnorm_0 @ 000]
{
    "input_i" : "-18.50",
    "input_tp" : "-1.20",
    "input_lra" : "5.10",
    "input_thresh" : "-28.60",
    "target_offset" : "2.50"
}"#;
        let parsed = parse_loudnorm_stats(sample).unwrap();
        assert_eq!(parsed.0, "-18.50");
        assert_eq!(parsed.4, "2.50");

        let ass = build_video_book_ass(
            "My Book",
            &[(0, 2500, "Chapter 1".to_string(), "Hello {world}!".to_string())],
        );
        assert!(ass.contains("Dialogue: 0,0:00:00.00,0:00:02.50,Chapter,,0,0,0,,Chapter 1"));
        assert!(ass.contains("Hello (world)!"));
    }

    #[test]
    fn exports_real_m4b_with_chapters_when_ffmpeg_available() {
        let ffmpeg_ok = background_command("ffmpeg")
            .arg("-version")
            .output()
            .is_ok_and(|o| o.status.success());
        if !ffmpeg_ok {
            return;
        }
        let dir = tempdir().unwrap();
        let make_tone_wav = |name: &str, freq_hz: f32, dur_sec: f32| -> PathBuf {
            let p = dir.path().join(name);
            let sr = 24_000u32;
            let spec = hound::WavSpec {
                channels: 1,
                sample_rate: sr,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            };
            let mut w = hound::WavWriter::create(&p, spec).unwrap();
            let frames = (sr as f32 * dur_sec) as usize;
            for i in 0..frames {
                let sample = ((2.0 * std::f32::consts::PI * freq_hz * i as f32 / sr as f32).sin()
                    * 12_000.0) as i16;
                w.write_sample(sample).unwrap();
            }
            w.finalize().unwrap();
            p
        };
        let wav1 = make_tone_wav("c1.wav", 440.0, 0.6);
        let wav2 = make_tone_wav("c2.wav", 554.37, 0.6);

        let make_seg = |id: &str, path: &Path, text: &str| AudiobookSegment {
            id: id.to_string(),
            index: 0,
            text: text.to_string(),
            spoken_text_override: None,
            speaker: None,
            voice_profile_id: None,
            voice_name: None,
            reference_audio_path: None,
            reference_text: None,
            style_prompt: None,
            pause_after_ms: 200,
            audio_file: Some(path.to_string_lossy().to_string()),
            audio_duration: Some(0.6),
            audio_quality: Some("good".to_string()),
            audio_quality_issues: Vec::new(),
            audio_peak_db: None,
            audio_mean_db: None,
            audio_silence_ratio: None,
            audio_lufs: None,
            audio_true_peak_db: None,
            status: "completed".to_string(),
            error: None,
            generation_fingerprint: None,
            takes: Vec::new(),
        };

        let project = AudiobookProject {
            schema_version: 1,
            id: "test-export".to_string(),
            source_file: None,
            source_format: "paste".to_string(),
            created_at: "2026-12-24T00:00:00Z".to_string(),
            updated_at: "2026-12-24T00:00:00Z".to_string(),
            metadata: AudiobookMetadata {
                title: "FFmpeg Smoke".to_string(),
                author: "Visiglot".to_string(),
                ..Default::default()
            },
            default_pause_ms: 200,
            chapter_pause_ms: 300,
            max_segment_chars: 500,
            normalize_polish_text: true,
            clean_text_for_speech: true,
            trim_audio_silence: false,
            remote_concurrency: 1,
            default_voice_profile_id: None,
            chapters: vec![
                AudiobookChapter {
                    id: "ch-1".to_string(),
                    title: "Chapter 1".to_string(),
                    included: true,
                    pause_after_ms: 300,
                    voice_profile_id: None,
                    segments: vec![make_seg("s1", &wav1, "One.")],
                },
                AudiobookChapter {
                    id: "ch-2".to_string(),
                    title: "Chapter 2".to_string(),
                    included: true,
                    pause_after_ms: 300,
                    voice_profile_id: None,
                    segments: vec![make_seg("s2", &wav2, "Two.")],
                },
            ],
        };

        let out_m4b = dir.path().join("out.m4b");
        let cancel = AudiobookExportCancel::default();
        let res = export_audiobook_core(
            &cancel,
            AudiobookExportRequest {
                project,
                output_path: out_m4b.to_string_lossy().to_string(),
                format: "m4b".to_string(),
                bitrate_kbps: Some(64),
                sample_rate: Some(24_000),
                mono: Some(true),
                normalize_loudness: true,
                target_lufs: -16.0,
                include_chapters: true,
                include_cover: false,
                background_music_path: None,
                music_volume: 0.18,
                music_duck_pct: 60.0,
            },
            |_, _, _, _, _| {},
        )
        .unwrap();

        assert!(out_m4b.is_file());
        assert!(res.file_size_bytes > 1000);
        assert_eq!(res.chapter_count, 2);
        assert_eq!(res.segment_count, 2);
        let probed = probe_duration(&out_m4b).unwrap();
        assert!(probed > 1.2, "Expected duration > 1.2s, got {probed}");
    }
}
