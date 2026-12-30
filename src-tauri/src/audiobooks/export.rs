use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::Emitter;
use tempfile::tempdir;

use crate::audio::{probe_duration, write_pcm_s16le_wav};
use crate::runtime_utils::background_command;

#[cfg(test)]
use super::ffmpeg_builder::build_ffmetadata;
use super::ffmpeg_builder::{
    ChapterMarker, FinalEncodeArgs, ResolvedSfxCue, build_ffmetadata_with_options,
    build_final_ffmpeg_args, build_video_book_ass, escape_concat_path, measure_two_pass_loudnorm,
    normalize_export_format_ext, validate_target_lufs,
};
use super::models::{AudiobookExportProgressEvent, AudiobookExportRequest, AudiobookExportResult};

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

const DEFAULT_EDGE_FADE_IN_MS: u32 = 25;
const DEFAULT_EDGE_FADE_OUT_MS: u32 = 35;

/// Applies short raised-cosine micro-fades at clip boundaries so concatenated
/// audiobook segments transition without clicks or abrupt noise-floor steps.
/// Clamps each ramp to at most 25% of the clip duration to preserve short words.
pub(crate) fn apply_edge_micro_fades_pcm16_wav(
    wav_path: &Path,
    fade_in_ms: u32,
    fade_out_ms: u32,
) -> Result<(), String> {
    if fade_in_ms == 0 && fade_out_ms == 0 {
        return Ok(());
    }
    let reader = hound::WavReader::open(wav_path).map_err(|e| {
        format!(
            "Failed reading WAV for micro-fade {}: {e}",
            wav_path.display()
        )
    })?;
    let spec = reader.spec();
    if spec.sample_format != hound::SampleFormat::Int || spec.bits_per_sample != 16 {
        return Ok(());
    }
    let channels = spec.channels.max(1) as usize;
    let mut samples: Vec<i16> = reader
        .into_samples::<i16>()
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("Failed decoding WAV samples {}: {e}", wav_path.display()))?;
    let total_frames = samples.len() / channels;
    if total_frames < 8 {
        return Ok(());
    }
    let max_ramp_frames = total_frames / 4;
    let in_frames = (((spec.sample_rate as u64) * (fade_in_ms as u64)) / 1000)
        .min(max_ramp_frames as u64) as usize;
    let out_frames = (((spec.sample_rate as u64) * (fade_out_ms as u64)) / 1000)
        .min(max_ramp_frames as u64) as usize;

    for i in 0..in_frames {
        let t = (i as f32 + 0.5) / (in_frames as f32);
        let gain = 0.5 - 0.5 * (std::f32::consts::PI * t).cos();
        let base = i * channels;
        for ch in 0..channels {
            let v = (samples[base + ch] as f32) * gain;
            samples[base + ch] = v.round().clamp(i16::MIN as f32, i16::MAX as f32) as i16;
        }
    }
    for i in 0..out_frames {
        let t = (i as f32 + 0.5) / (out_frames as f32);
        let gain = 0.5 + 0.5 * (std::f32::consts::PI * t).cos();
        let frame_idx = total_frames - out_frames + i;
        let base = frame_idx * channels;
        for ch in 0..channels {
            let v = (samples[base + ch] as f32) * gain;
            samples[base + ch] = v.round().clamp(i16::MIN as f32, i16::MAX as f32) as i16;
        }
    }

    let mut writer = hound::WavWriter::create(wav_path, spec)
        .map_err(|e| format!("Failed writing faded WAV {}: {e}", wav_path.display()))?;
    for s in samples {
        writer
            .write_sample(s)
            .map_err(|e| format!("Failed writing faded sample {}: {e}", wav_path.display()))?;
    }
    writer
        .finalize()
        .map_err(|e| format!("Failed finalizing faded WAV {}: {e}", wav_path.display()))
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

struct ReadyClip {
    segment_id: String,
    speaker: String,
    path: PathBuf,
    pause_ms: u32,
    text: String,
}

struct ReadyChapter<'a> {
    title: &'a str,
    pause_ms: u32,
    clips: Vec<ReadyClip>,
}

pub(crate) fn export_audiobook_sync(
    app: &tauri::AppHandle,
    cancel_flag: &AudiobookExportCancel,
    request: AudiobookExportRequest,
) -> Result<AudiobookExportResult, String> {
    export_audiobook_core(
        cancel_flag,
        request,
        |stage, current, total, progress, msg| {
            emit_progress(app, stage, current, total, progress, msg);
        },
    )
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
    let sample_rate = request
        .sample_rate
        .unwrap_or(default_sr)
        .clamp(16_000, 48_000);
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
                    clips.push(ReadyClip {
                        segment_id: seg.id.clone(),
                        speaker: seg
                            .speaker
                            .as_deref()
                            .filter(|s| !s.trim().is_empty())
                            .or(seg.voice_name.as_deref().filter(|s| !s.trim().is_empty()))
                            .unwrap_or("Narrator")
                            .to_string(),
                        path: pb,
                        pause_ms: seg.pause_after_ms,
                        text: seg.text.clone(),
                    });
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
        for clip in &chapter.clips {
            seq += 1;
            let dst = work_dir.path().join(format!("seg_{seq:05}.wav"));
            flat_jobs.push((seq - 1, clip.path.as_path(), dst));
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
                scope.spawn(move || {
                    loop {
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
                                if let Err(err) = apply_edge_micro_fades_pcm16_wav(
                                    dst,
                                    DEFAULT_EDGE_FADE_IN_MS,
                                    DEFAULT_EDGE_FADE_OUT_MS,
                                ) {
                                    log::warn!(
                                        "[Audiobooks][microfade:skipped] path={} error={err}",
                                        dst.display()
                                    );
                                }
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
                    }
                })
            })
            .collect();

        for h in handles {
            let _ = h.join();
        }
    });

    if cancel_flag.is_cancelled() {
        on_progress(
            "cancelled",
            completed_count.load(Ordering::Acquire),
            total_segments,
            0.0,
            "Export cancelled",
        );
        return Err("Export cancelled".to_string());
    }
    if let Some(err) = first_error.into_inner().ok().flatten() {
        on_progress(
            "failed",
            completed_count.load(Ordering::Acquire),
            total_segments,
            0.0,
            &err,
        );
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
    let mut epub_chapters: Vec<super::epub3::Epub3ChapterInput<'_>> = Vec::new();
    let mut audacity_clips: Vec<super::audacity_export::AudacityClipSpec> = Vec::new();
    let mut segment_starts: HashMap<String, u64> = HashMap::new();
    let mut cursor_ms: u64 = 0;
    let mut flat_idx = 0usize;

    for (ch_idx, chapter) in ready_chapters.iter().enumerate() {
        let ch_start_ms = cursor_ms;
        let mut ch_cursor_ms: u64 = 0;
        let mut ch_concat_lines: Vec<String> = Vec::new();
        let mut ch_epub_segs: Vec<super::epub3::Epub3SegmentSpan> = Vec::new();

        for (seg_idx, clip) in chapter.clips.iter().enumerate() {
            let (_, _, wav_path) = &flat_jobs[flat_idx];
            let dur_ms = measured_durations[flat_idx];
            flat_idx += 1;

            let seg_start_ms = cursor_ms;
            let ch_seg_start_ms = ch_cursor_ms;
            segment_starts.insert(clip.segment_id.clone(), seg_start_ms);
            let file_line = format!("file '{}'", escape_concat_path(wav_path));
            concat_lines.push(file_line.clone());
            ch_concat_lines.push(file_line);
            cursor_ms += dur_ms;
            ch_cursor_ms += dur_ms;
            ass_entries.push((
                seg_start_ms,
                cursor_ms,
                chapter.title.to_string(),
                clip.text.clone(),
            ));
            ch_epub_segs.push(super::epub3::Epub3SegmentSpan {
                id: format!("seg_{:04}", seg_idx + 1),
                text: clip.text.clone(),
                start_ms: ch_seg_start_ms,
                end_ms: ch_cursor_ms,
            });
            audacity_clips.push(super::audacity_export::AudacityClipSpec {
                speaker: clip.speaker.clone(),
                wav_path: wav_path.clone(),
                start_ms: seg_start_ms,
                duration_ms: dur_ms,
                label_text: clip.text.clone(),
            });

            let is_last_in_chapter = seg_idx + 1 == chapter.clips.len();
            let is_last_chapter = ch_idx + 1 == ready_chapters.len();
            let pause_ms = if is_last_in_chapter {
                if is_last_chapter { 0 } else { chapter.pause_ms }
            } else {
                clip.pause_ms
            };

            if let Some(sil_path) = ensure_silence_wav(
                &mut silence_cache,
                work_dir.path(),
                pause_ms,
                sample_rate,
                channels,
            )? {
                let sil_line = format!("file '{}'", escape_concat_path(&sil_path));
                concat_lines.push(sil_line.clone());
                cursor_ms += pause_ms as u64;
                if !is_last_in_chapter {
                    ch_concat_lines.push(sil_line);
                    ch_cursor_ms += pause_ms as u64;
                }
            }
        }

        epub_chapters.push(super::epub3::Epub3ChapterInput {
            title: chapter.title,
            segments: ch_epub_segs,
            concat_lines: ch_concat_lines,
            duration_ms: ch_cursor_ms,
        });

        markers.push(ChapterMarker {
            title: chapter.title.to_string(),
            start_ms: ch_start_ms,
            end_ms: cursor_ms,
        });
    }

    if cancel_flag.is_cancelled() {
        return Err("Export cancelled".to_string());
    }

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

    if format == "epub" {
        return super::epub3::export_epub3_readalong(
            super::epub3::Epub3ExportParams {
                metadata: &request.project.metadata,
                chapters: epub_chapters,
                work_dir: work_dir.path(),
                output_path: &output_path,
                cover_path: cover_path.as_deref(),
                sample_rate,
                bitrate_kbps,
                include_ai_disclosure: request.include_ai_disclosure,
                total_segments,
            },
            on_progress,
        );
    }

    if format == "audacity" {
        let ch_labels = markers
            .iter()
            .map(|m| super::audacity_export::AudacityChapterLabel {
                title: m.title.clone(),
                start_ms: m.start_ms,
                end_ms: m.end_ms,
            })
            .collect();
        return super::audacity_export::export_audacity_multitrack_zip(
            super::audacity_export::AudacityExportParams {
                title: &request.project.metadata.title,
                clips: audacity_clips,
                chapters: ch_labels,
                sample_rate,
                channels,
                total_duration_ms: cursor_ms,
                output_path: &output_path,
                total_segments,
            },
            on_progress,
        );
    }

    let concat_path = work_dir.path().join("concat.txt");
    let mut concat_file =
        fs::File::create(&concat_path).map_err(|e| format!("Cannot create concat list: {e}"))?;
    concat_file
        .write_all(concat_lines.join("\n").as_bytes())
        .map_err(|e| format!("Cannot write concat list: {e}"))?;

    let metadata_path = work_dir.path().join("ffmetadata.txt");
    let meta_text = build_ffmetadata_with_options(
        &request.project.metadata,
        &markers,
        request.include_chapters,
        request.include_ai_disclosure,
    );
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

    let music_path = request
        .background_music_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_file());

    let resolved_sfx: Vec<ResolvedSfxCue> = request
        .sfx_cues
        .iter()
        .filter_map(|cue| {
            let pb = PathBuf::from(cue.path.trim());
            if cue.path.trim().is_empty() || !pb.is_file() {
                return None;
            }
            let start_ms = cue
                .segment_id
                .as_deref()
                .and_then(|id| segment_starts.get(id).copied())
                .or(cue.start_ms)
                .unwrap_or(0);
            Some(ResolvedSfxCue {
                path: pb,
                start_ms,
                volume: if cue.volume.is_finite() {
                    cue.volume.clamp(0.0, 2.0)
                } else {
                    0.6
                },
            })
        })
        .collect();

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
        sfx_cues: &resolved_sfx,
        ass_path: ass_path.as_deref(),
        total_duration_sec: total_duration_seconds,
        mastering_preset: Some(request.mastering_preset.as_str()),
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
    use crate::audiobooks::ffmpeg_builder::parse_loudnorm_stats;
    use crate::audiobooks::models::{
        AudiobookChapter, AudiobookMetadata, AudiobookProject, AudiobookSegment, AudiobookSfxCue,
    };

    fn ffmpeg_available() -> bool {
        background_command("ffmpeg")
            .arg("-version")
            .output()
            .is_ok_and(|o| o.status.success())
    }

    fn write_tone_wav(dir: &Path, name: &str, freq_hz: f32, dur_sec: f32) -> PathBuf {
        let p = dir.join(name);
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
    }

    fn make_sample_project(wav1: &Path, wav2: &Path, cover: Option<&Path>) -> AudiobookProject {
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
            lora_path: None,
            lora_scale: None,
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
            audio_snr_db: None,
            audio_crest_db: None,
            audio_clipping_ratio: None,
            audio_hf_rolloff_ratio: None,
            audio_acoustic_score: None,
            asr_verification_score: None,
            speaker_similarity: None,
            asr_transcribed_text: None,
            status: "completed".to_string(),
            error: None,
            generation_fingerprint: None,
            takes: Vec::new(),
        };

        AudiobookProject {
            schema_version: 1,
            id: "test-export".to_string(),
            source_file: None,
            source_format: "paste".to_string(),
            created_at: "2026-12-24T00:00:00Z".to_string(),
            updated_at: "2026-12-24T00:00:00Z".to_string(),
            metadata: AudiobookMetadata {
                title: "FFmpeg Smoke".to_string(),
                author: "Visiglot".to_string(),
                cover_path: cover.map(|p| p.to_string_lossy().to_string()),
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
            series_id: None,
            character_roster: Vec::new(),
            pronunciation_rules: Vec::new(),
            export_prefs: None,
            chapters: vec![
                AudiobookChapter {
                    id: "ch-1".to_string(),
                    title: "Chapter 1".to_string(),
                    included: true,
                    pause_after_ms: 300,
                    voice_profile_id: None,
                    segments: vec![make_seg("s1", wav1, "One.")],
                },
                AudiobookChapter {
                    id: "ch-2".to_string(),
                    title: "Chapter 2".to_string(),
                    included: true,
                    pause_after_ms: 300,
                    voice_profile_id: None,
                    segments: vec![make_seg("s2", wav2, "Two.")],
                },
            ],
        }
    }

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
        assert!(!rendered.contains("ai_generated=true"));

        let disclosed = build_ffmetadata_with_options(&meta, &chapters, true, true);
        assert!(disclosed.contains("ai_generated=true"));
        assert!(disclosed.contains("Generated with AI voice synthesis (Visiglot)"));
    }

    #[test]
    fn builds_m4b_opus_and_videobook_ffmpeg_args_properly() {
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
            sfx_cues: &[],
            ass_path: None,
            total_duration_sec: 12.0,
            mastering_preset: Some("voice-clean"),
        });
        assert!(m4b_args.contains(&"ipod".to_string()));
        assert!(m4b_args.contains(&"attached_pic".to_string()));
        assert!(
            m4b_args
                .iter()
                .any(|a| a.starts_with("highpass=f=80,deesser") && a.contains("loudnorm=I=-16.0"))
        );

        let sfx = [ResolvedSfxCue {
            path: PathBuf::from("boom.wav"),
            start_ms: 1500,
            volume: 0.5,
        }];
        let mp4_args = build_final_ffmpeg_args(&FinalEncodeArgs {
            concat_path: Path::new("concat.txt"),
            metadata_path: Path::new("meta.txt"),
            cover_path: Some(Path::new("cover.png")),
            output_path: Path::new("book.mp4"),
            format: "mp4",
            bitrate_kbps: 128,
            sample_rate: 48_000,
            normalize_loudness: false,
            target_lufs: -16.0,
            loudnorm_filter: None,
            music_path: Some(Path::new("bgm.mp3")),
            music_volume: 0.2,
            music_duck_pct: 70.0,
            sfx_cues: &sfx,
            ass_path: Some(Path::new("videobook.ass")),
            total_duration_sec: 20.0,
            mastering_preset: None,
        });
        let fc = mp4_args
            .windows(2)
            .find(|w| w[0] == "-filter_complex")
            .map(|w| w[1].as_str())
            .unwrap();
        assert!(fc.contains("sidechaincompress"));
        assert!(fc.contains("adelay=1500|1500"));
        assert!(fc.contains("gblur=sigma=8"));
        assert!(fc.contains("subtitles="));
        assert!(fc.contains("[vout]"));
        assert!(!mp4_args.contains(&"-vf".to_string()));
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
            &[(
                0,
                2500,
                "Chapter 1".to_string(),
                "Hello {world}!".to_string(),
            )],
        );
        assert!(ass.contains("Dialogue: 0,0:00:00.00,0:00:02.50,Chapter,,0,0,0,,Chapter 1"));
        assert!(ass.contains("Hello (world)!"));
    }

    #[test]
    fn exports_real_m4b_with_bgm_ducking_and_sfx_when_ffmpeg_available() {
        if !ffmpeg_available() {
            return;
        }
        let dir = tempdir().unwrap();
        let wav1 = write_tone_wav(dir.path(), "c1.wav", 440.0, 0.6);
        let wav2 = write_tone_wav(dir.path(), "c2.wav", 554.37, 0.6);
        let bgm = write_tone_wav(dir.path(), "bgm.wav", 220.0, 1.0);
        let sfx = write_tone_wav(dir.path(), "sfx.wav", 880.0, 0.25);

        let out_m4b = dir.path().join("ducked.m4b");
        let cancel = AudiobookExportCancel::default();
        let res = export_audiobook_core(
            &cancel,
            AudiobookExportRequest {
                project: make_sample_project(&wav1, &wav2, None),
                output_path: out_m4b.to_string_lossy().to_string(),
                format: "m4b".to_string(),
                bitrate_kbps: Some(64),
                sample_rate: Some(24_000),
                mono: Some(true),
                normalize_loudness: true,
                target_lufs: -16.0,
                include_chapters: true,
                include_cover: false,
                background_music_path: Some(bgm.to_string_lossy().to_string()),
                music_volume: 0.25,
                music_duck_pct: 70.0,
                sfx_cues: vec![AudiobookSfxCue {
                    path: sfx.to_string_lossy().to_string(),
                    segment_id: Some("s2".to_string()),
                    start_ms: None,
                    volume: 0.5,
                }],
                include_ai_disclosure: false,
                mastering_preset: String::new(),
            },
            |_, _, _, _, _| {},
        )
        .unwrap();

        assert!(out_m4b.is_file());
        assert!(res.file_size_bytes > 1000);
        assert_eq!(res.chapter_count, 2);
        let probed = probe_duration(&out_m4b).unwrap();
        assert!(probed > 1.2, "Expected duration > 1.2s, got {probed}");
    }

    #[test]
    fn exports_real_videobook_mp4_with_cover_ass_and_bgm_when_ffmpeg_available() {
        if !ffmpeg_available() {
            return;
        }
        let dir = tempdir().unwrap();
        let wav1 = write_tone_wav(dir.path(), "v1.wav", 440.0, 0.6);
        let wav2 = write_tone_wav(dir.path(), "v2.wav", 523.25, 0.6);
        let bgm = write_tone_wav(dir.path(), "vbgm.wav", 196.0, 1.0);
        let cover = dir.path().join("cover.png");
        let img = image::RgbImage::from_fn(64, 64, |x, y| {
            image::Rgb([(x * 4) as u8, (y * 3) as u8, 128])
        });
        img.save(&cover).unwrap();

        let out_mp4 = dir.path().join("videobook.mp4");
        let cancel = AudiobookExportCancel::default();
        let res = export_audiobook_core(
            &cancel,
            AudiobookExportRequest {
                project: make_sample_project(&wav1, &wav2, Some(&cover)),
                output_path: out_mp4.to_string_lossy().to_string(),
                format: "mp4".to_string(),
                bitrate_kbps: Some(96),
                sample_rate: Some(48_000),
                mono: Some(true),
                normalize_loudness: false,
                target_lufs: -16.0,
                include_chapters: true,
                include_cover: true,
                background_music_path: Some(bgm.to_string_lossy().to_string()),
                music_volume: 0.2,
                music_duck_pct: 60.0,
                sfx_cues: Vec::new(),
                include_ai_disclosure: false,
                mastering_preset: "broadcast".to_string(),
            },
            |_, _, _, _, _| {},
        )
        .unwrap();

        assert!(out_mp4.is_file());
        assert!(res.file_size_bytes > 2000);
        assert_eq!(res.format, "mp4");
        let probed = probe_duration(&out_mp4).unwrap();
        assert!(probed > 1.2, "Expected MP4 duration > 1.2s, got {probed}");
    }

    #[test]
    fn micro_fades_smooth_clip_edges_without_muting_center() {
        let dir = tempfile::tempdir().unwrap();
        let wav_path = dir.path().join("edge.wav");
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 16_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        };
        let mut writer = hound::WavWriter::create(&wav_path, spec).unwrap();
        for _ in 0..3200 {
            writer.write_sample(20_000_i16).unwrap();
        }
        writer.finalize().unwrap();

        apply_edge_micro_fades_pcm16_wav(&wav_path, 25, 35).unwrap();
        let samples: Vec<i16> = hound::WavReader::open(&wav_path)
            .unwrap()
            .into_samples::<i16>()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(samples.len(), 3200);
        assert!(
            samples[0].abs() < 200,
            "start edge should fade in near 0, got {}",
            samples[0]
        );
        assert!(
            samples[3199].abs() < 200,
            "end edge should fade out near 0, got {}",
            samples[3199]
        );
        assert_eq!(samples[1600], 20_000, "center sample must remain untouched");
    }
}
