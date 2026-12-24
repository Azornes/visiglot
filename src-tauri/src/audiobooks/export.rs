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

pub(crate) fn normalize_export_format(raw: &str) -> Result<&'static str, String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "m4b" => Ok("m4b"),
        "mp3" => Ok("mp3"),
        "opus" => Ok("opus"),
        "flac" => Ok("flac"),
        "wav" => Ok("wav"),
        other => Err(format!(
            "Unsupported audiobook export format '{other}'. Supported: m4b, mp3, opus, flac, wav."
        )),
    }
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
}

struct ReadyChapter<'a> {
    title: &'a str,
    pause_ms: u32,
    clips: Vec<(PathBuf, u32)>,
}

pub(crate) fn build_final_ffmpeg_args(spec: &FinalEncodeArgs<'_>) -> Vec<String> {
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
    if let Some(cover) = attached_cover {
        args.push("-i".to_string());
        args.push(cover.to_string_lossy().to_string());
    }

    args.push("-map".to_string());
    args.push("0:a".to_string());
    args.push("-map_metadata".to_string());
    args.push("1".to_string());
    if matches!(spec.format, "m4b" | "mp3" | "opus" | "flac") {
        args.push("-map_chapters".to_string());
        args.push("1".to_string());
    }

    if let Some(cover) = attached_cover {
        let ext = cover
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("jpg")
            .to_ascii_lowercase();
        let vcodec = if ext == "png" { "png" } else { "mjpeg" };
        args.push("-map".to_string());
        args.push("2:v".to_string());
        args.push("-c:v".to_string());
        args.push(vcodec.to_string());
        args.push("-disposition:v:0".to_string());
        args.push("attached_pic".to_string());
    }

    if spec.normalize_loudness {
        args.push("-af".to_string());
        args.push(format!("loudnorm=I={:.1}:TP=-1.5:LRA=11", spec.target_lufs));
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
    cancel_flag.reset();
    let format = normalize_export_format(&request.format)?;
    let target_lufs = validate_target_lufs(request.target_lufs)?;
    let default_sr = match format {
        "opus" => 48_000,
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
                    clips.push((pb, seg.pause_after_ms));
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
    let mut silence_cache: HashMap<u32, PathBuf> = HashMap::new();
    let mut concat_lines: Vec<String> = Vec::new();
    let mut markers: Vec<ChapterMarker> = Vec::new();
    let mut cursor_ms: u64 = 0;
    let mut processed = 0usize;

    for (ch_idx, chapter) in ready_chapters.iter().enumerate() {
        let ch_start_ms = cursor_ms;
        for (seg_idx, (clip_path, seg_pause_ms)) in chapter.clips.iter().enumerate() {
            if cancel_flag.is_cancelled() {
                emit_progress(app, "cancelled", processed, total_segments, 0.0, "Export cancelled");
                return Err("Export cancelled".to_string());
            }

            processed += 1;
            let prog = (processed as f32 / total_segments as f32) * 0.78;
            emit_progress(
                app,
                "preparing",
                processed,
                total_segments,
                prog,
                &format!("Preparing segment {processed}/{total_segments}..."),
            );

            let wav_path = work_dir.path().join(format!("seg_{processed:05}.wav"));
            let dur_sec = normalize_clip_to_wav(clip_path, &wav_path, sample_rate, channels)?;
            let dur_ms = (dur_sec.max(0.0) * 1000.0).round() as u64;
            concat_lines.push(format!("file '{}'", escape_concat_path(&wav_path)));
            cursor_ms += dur_ms;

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

    emit_progress(
        app,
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
    });

    let output = background_command("ffmpeg")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to run FFmpeg encoder: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        emit_progress(app, "failed", processed, total_segments, 0.0, &stderr);
        return Err(format!("FFmpeg audiobook export failed: {stderr}"));
    }

    let file_size_bytes = fs::metadata(&output_path).map(|m| m.len()).unwrap_or(0);
    let total_duration_seconds = cursor_ms as f32 / 1000.0;

    emit_progress(
        app,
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
        });
        assert!(opus_args.contains(&"libopus".to_string()));
        assert!(!opus_args.contains(&"attached_pic".to_string()));
    }
}
