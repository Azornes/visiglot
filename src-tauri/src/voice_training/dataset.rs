use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use serde_json::json;

use crate::{audiocpp::AudioCppState, speech::transcribe_worker::decode_wav_to_mono_at_rate};

use super::{DatasetClipMeta, DatasetPrepConfig, DatasetPrepReport, DatasetProgressEvent};

const SUPPORTED_EXTENSIONS: &[&str] = &["wav", "flac", "mp3", "ogg", "m4a", "opus"];
const CLIPPING_ABS_THRESHOLD: f32 = 0.99;
const MAX_CONSECUTIVE_CLIPPED: usize = 4;
const TARGET_DBFS: f32 = -20.0;
const GAIN_CAP_DB: f32 = 3.0;
const MIN_CHARS_PER_SEC: f32 = 4.0;
const MAX_CHARS_PER_SEC: f32 = 28.0;

const BLOCKED_COMMERCIAL_MODELS: &[&str] = &[
    "dialogue-sidon2",
    "bs-roformer-ep368",
    "mel-band-roformer",
];

/// Returns `true` when the given `audio.cpp` model ID is restricted or unverified for
/// commercial redistribution (e.g. CC-BY-NC-4.0 `dialogue-sidon2`, unverified `bs-roformer-ep368`).
pub fn is_model_blocked_in_commercial_mode(model_id: &str) -> bool {
    let lower = model_id.trim().to_ascii_lowercase();
    BLOCKED_COMMERCIAL_MODELS.iter().any(|b| lower == *b)
}

/// Returns the mandatory AudioVAE / codec encoder sample rate for the given target model.
/// VoxCPM 2 encodes via 16 kHz AudioVAE even though its decoder outputs 48 kHz.
pub fn target_encoder_sample_rate(target_model: &str) -> u32 {
    let lower = target_model.to_ascii_lowercase();
    if lower.contains("voxcpm1.5") || lower.contains("voxcpm-1.5") {
        44_100
    } else if lower.contains("qwen3-asr") || lower.contains("qwen3_asr") {
        16_000
    } else if lower.contains("qwen3")
        || lower.contains("omnivoice")
        || lower.contains("f5-tts")
        || lower.contains("f5_tts")
        || lower.contains("outetts")
        || lower.contains("vibevoice")
    {
        24_000
    } else if lower.contains("zonos3")
        || lower.contains("fish")
        || lower.contains("drama3")
        || lower.contains("drama-3")
        || lower.contains("yue2")
    {
        44_100
    } else if lower.contains("irodori")
        || lower.contains("ace-step")
        || lower.contains("ace_step")
        || lower.contains("ace-music")
        || lower.contains("ace_music")
    {
        48_000
    } else {
        16_000
    }
}

/// Returns `true` when the signal contains more than `MAX_CONSECUTIVE_CLIPPED` consecutive
/// samples at or above `CLIPPING_ABS_THRESHOLD` (common in shouted game dialogue).
pub fn has_excessive_clipping(samples: &[f32]) -> bool {
    let mut streak = 0usize;
    for &s in samples {
        if s.abs() >= CLIPPING_ABS_THRESHOLD {
            streak += 1;
            if streak > MAX_CONSECUTIVE_CLIPPED {
                return true;
            }
        } else {
            streak = 0;
        }
    }
    false
}

/// Computes root-mean-square energy in linear amplitude.
pub fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum_sq: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
    (sum_sq / samples.len() as f64).sqrt() as f32
}

/// Estimates SNR (dB) comparing active speech frame RMS (90th percentile) to noise floor (15th percentile).
pub fn estimate_snr_db(samples: &[f32], sample_rate: u32) -> f32 {
    let frame_len = ((sample_rate as usize) * 30 / 1000).max(160);
    if samples.len() < frame_len * 2 {
        return 0.0;
    }
    let mut energies: Vec<f32> = samples
        .chunks_exact(frame_len)
        .map(rms)
        .filter(|e| e.is_finite())
        .collect();
    if energies.len() < 4 {
        return 0.0;
    }
    energies.sort_by(|a, b| a.total_cmp(b));
    let noise_idx = ((energies.len() - 1) * 15) / 100;
    let speech_idx = ((energies.len() - 1) * 90) / 100;
    let noise = energies[noise_idx].max(1e-6);
    let speech = energies[speech_idx].max(noise);
    20.0 * (speech / noise).log10()
}

/// Normalizes audio toward `TARGET_DBFS` (-20 dBFS) with a hard gain cap of `±GAIN_CAP_DB` (±3 dB)
/// so whispers do not explode noise and shouts preserve dynamic range.
pub fn normalize_dbfs_capped(samples: &mut [f32], target_dbfs: f32, max_abs_gain_db: f32) {
    let current_rms = rms(samples);
    if current_rms < 1e-6 {
        return;
    }
    let current_dbfs = 20.0 * current_rms.log10();
    let delta_db = (target_dbfs - current_dbfs).clamp(-max_abs_gain_db, max_abs_gain_db);
    let gain = 10.0_f32.powf(delta_db / 20.0);
    for s in samples.iter_mut() {
        *s = (*s * gain).clamp(-0.999, 0.999);
    }
}

/// Prosody-aware energy VAD with dual-threshold hysteresis and short hangover that segments
/// mono PCM into `(start, end)` sample ranges without chopping soft Polish endings/fricatives.
/// Merges gaps shorter than `merge_gap_ms` and drops segments shorter than `min_sec` after clamping.
pub fn segment_speech_rms(
    samples: &[f32],
    sample_rate: u32,
    min_sec: f32,
    max_sec: f32,
    padding_ms: u32,
    merge_gap_ms: u32,
) -> Vec<(usize, usize)> {
    if samples.is_empty() || sample_rate == 0 {
        return Vec::new();
    }
    let frame_len = ((sample_rate as usize) * 30 / 1000).max(160);
    let frame_energies: Vec<f32> = samples.chunks(frame_len).map(rms).collect();
    if frame_energies.is_empty() {
        return Vec::new();
    }
    let mut sorted = frame_energies.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let raw_noise_floor = sorted[((sorted.len() - 1) * 15) / 100];
    let peak = sorted[((sorted.len() - 1) * 95) / 100];
    // Tightly trimmed game dialogue or continuous audiobook tracks may contain <15% silence,
    // which otherwise pushes the 15th-percentile noise estimate up to speech level and drops
    // the whole file. Cap the floor relative to peak so speech always remains detectable.
    let noise_floor = raw_noise_floor.min(peak * 0.20);
    let enter_threshold = (noise_floor * 3.5).max(peak * 0.10).max(0.010).min(peak.max(0.010) * 0.65);
    let exit_threshold = (noise_floor * 2.0)
        .max(peak * 0.045)
        .max(0.005)
        .min(enter_threshold);
    let hangover_frames = 2usize;

    let mut raw_ranges: Vec<(usize, usize)> = Vec::new();
    let mut in_speech = false;
    let mut start_frame = 0usize;
    let mut quiet_streak = 0usize;
    for (idx, &e) in frame_energies.iter().enumerate() {
        if !in_speech {
            if e >= enter_threshold {
                in_speech = true;
                start_frame = idx;
                quiet_streak = 0;
            }
        } else if e >= exit_threshold {
            quiet_streak = 0;
        } else {
            quiet_streak += 1;
            if quiet_streak > hangover_frames {
                let end_frame = idx.saturating_sub(quiet_streak.saturating_sub(1));
                in_speech = false;
                quiet_streak = 0;
                raw_ranges.push((
                    start_frame * frame_len,
                    (end_frame * frame_len).min(samples.len()),
                ));
            }
        }
    }
    if in_speech {
        raw_ranges.push((start_frame * frame_len, samples.len()));
    }

    let merge_gap_samples = (sample_rate as usize) * (merge_gap_ms as usize) / 1000;
    let max_samples = (max_sec.max(min_sec + 1.0) * sample_rate as f32) as usize;
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for (s, e) in raw_ranges {
        if let Some(last) = merged.last_mut()
            && s.saturating_sub(last.1) <= merge_gap_samples
            && e.saturating_sub(last.0) <= max_samples
        {
            last.1 = e;
            continue;
        }
        merged.push((s, e));
    }

    let pad_samples = (sample_rate as usize) * (padding_ms as usize) / 1000;
    let min_samples = (min_sec.max(0.5) * sample_rate as f32) as usize;
    let mut final_ranges = Vec::new();

    for (s, e) in merged {
        let mut cursor = s;
        while cursor < e {
            let remaining = e.saturating_sub(cursor);
            let chunk_end = if remaining <= max_samples {
                e
            } else {
                // Snap long continuous spans to the quietest pause valley inside
                // [min_samples, max_samples] so words are not sliced mid-syllable.
                let min_end_frame = ((cursor + min_samples) / frame_len)
                    .max((cursor / frame_len) + 1);
                let max_end_frame = ((cursor + max_samples) / frame_len)
                    .min(frame_energies.len().saturating_sub(1));
                let search_start = min_end_frame.min(max_end_frame);
                // Prefer the quietest valley in the second half of the allowed window
                // when available, keeping clip lengths well-balanced.
                let preferred_start = ((cursor + (max_samples * 55) / 100) / frame_len)
                    .clamp(search_start, max_end_frame);
                let mut best_frame = max_end_frame;
                let mut best_energy = f32::INFINITY;
                for (offset, &energy) in frame_energies[preferred_start..=max_end_frame]
                    .iter()
                    .enumerate()
                {
                    if energy < best_energy {
                        best_energy = energy;
                        best_frame = preferred_start + offset;
                    }
                }
                if best_energy > exit_threshold && search_start < preferred_start {
                    for (offset, &energy) in frame_energies[search_start..preferred_start]
                        .iter()
                        .enumerate()
                    {
                        if energy < best_energy {
                            best_energy = energy;
                            best_frame = search_start + offset;
                        }
                    }
                }
                ((best_frame * frame_len) + frame_len / 2).clamp(cursor + min_samples, e)
            };
            if chunk_end.saturating_sub(cursor) >= min_samples {
                let padded_start = cursor.saturating_sub(pad_samples);
                let padded_end = (chunk_end + pad_samples).min(samples.len());
                final_ranges.push((padded_start, padded_end));
            }
            if chunk_end == e {
                break;
            }
            // Skip past the tiny quiet valley gap if it stays below exit_threshold.
            cursor = chunk_end;
            let mut next_frame = cursor / frame_len;
            while next_frame < e / frame_len
                && next_frame < frame_energies.len()
                && frame_energies[next_frame] < exit_threshold
            {
                next_frame += 1;
            }
            cursor = (next_frame * frame_len).max(cursor).min(e);
        }
    }

    final_ranges
}

/// Picks the cleanest reference clip from a prepared dataset (preferring 5–12 s duration,
/// high SNR, low clipping risk, and moderate speaking rate) for zero-shot / speaker-filter reuse.
pub fn select_best_reference_clip(clips: &[DatasetClipMeta]) -> Option<&DatasetClipMeta> {
    clips.iter().max_by(|a, b| {
        let score = |c: &DatasetClipMeta| -> f32 {
            let dur_score = if (6.0..=11.0).contains(&c.duration_sec) {
                10.0
            } else if (5.0..=12.5).contains(&c.duration_sec) {
                7.0
            } else if (3.5..=14.0).contains(&c.duration_sec) {
                3.0
            } else {
                0.0
            };
            let sim_score = c.speaker_similarity.unwrap_or(0.75) * 8.0;
            let snr_score = c.snr_db.clamp(0.0, 45.0) * 0.4;
            let cps = c.text.chars().filter(|ch| !ch.is_whitespace()).count() as f32
                / c.duration_sec.max(0.1);
            let pace_score = if (10.0..=19.0).contains(&cps) { 2.0 } else { 0.0 };
            dur_score + sim_score + snr_score + pace_score
        };
        score(a).total_cmp(&score(b))
    })
}

/// Splits mono PCM into overlapping sub-windows (default 2.0 s window, 1.0 s hop) so speaker
/// identity verification can catch a second speaker entering mid-clip.
pub fn extract_sub_windows(
    samples: &[f32],
    sample_rate: u32,
    window_sec: f32,
    hop_sec: f32,
    max_windows: usize,
) -> Vec<&[f32]> {
    if sample_rate == 0 || max_windows == 0 {
        return Vec::new();
    }
    let win_len = (window_sec.max(0.5) * sample_rate as f32) as usize;
    let hop_len = (hop_sec.max(0.25) * sample_rate as f32) as usize;
    if samples.len() <= win_len {
        return vec![samples];
    }
    let mut windows = Vec::new();
    let mut start = 0usize;
    while start + win_len <= samples.len() && windows.len() < max_windows {
        windows.push(&samples[start..start + win_len]);
        start += hop_len;
    }
    if windows.len() < max_windows
        && let Some(tail_start) = samples.len().checked_sub(win_len)
        && tail_start > start.saturating_sub(hop_len)
    {
        windows.push(&samples[tail_start..]);
    }
    windows
}

/// Computes cosine similarity between two speaker embedding vectors.
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> Option<f32> {
    if a.is_empty() || a.len() != b.len() {
        return None;
    }
    let mut dot = 0.0_f64;
    let mut na = 0.0_f64;
    let mut nb = 0.0_f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        dot += f64::from(x) * f64::from(y);
        na += f64::from(x) * f64::from(x);
        nb += f64::from(y) * f64::from(y);
    }
    let denom = na.sqrt() * nb.sqrt();
    if denom < 1e-12 {
        return None;
    }
    Some((dot / denom) as f32)
}

/// Strips non-speech bracket tags like `[angry]`, `[laugh]`, or `(whisper)` for models that do not
/// support inline tag conditioning during fine-tuning.
pub fn strip_non_speech_tags(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut depth_sq = 0usize;
    let mut depth_paren = 0usize;
    for ch in text.chars() {
        match ch {
            '[' => depth_sq += 1,
            ']' if depth_sq > 0 => depth_sq -= 1,
            '(' => depth_paren += 1,
            ')' if depth_paren > 0 => depth_paren -= 1,
            _ if depth_sq == 0 && depth_paren == 0 => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Filters ASR hallucinations by checking plausible speaking rate (chars/sec).
pub fn is_speaking_rate_plausible(text: &str, duration_sec: f32) -> bool {
    if duration_sec <= 0.1 {
        return false;
    }
    let char_count = text.chars().filter(|c| !c.is_whitespace()).count();
    if char_count == 0 {
        return false;
    }
    let cps = char_count as f32 / duration_sec;
    (MIN_CHARS_PER_SEC..=MAX_CHARS_PER_SEC).contains(&cps)
}

/// Deterministic train/val split keeping at least 1 validation clip when `len >= 4`.
pub fn split_train_val(len: usize, val_ratio: f32) -> (usize, usize) {
    if len == 0 {
        return (0, 0);
    }
    if len < 4 {
        return (len, 0);
    }
    let clamped = val_ratio.clamp(0.02, 0.25);
    let val_count = ((len as f32 * clamped).round() as usize).max(1).min(len - 1);
    (len - val_count, val_count)
}

fn encode_mono_pcm16_wav(samples: &[f32], sample_rate: u32) -> Result<Vec<u8>, String> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    {
        let mut writer = hound::WavWriter::new(&mut cursor, spec)
            .map_err(|e| format!("Failed to create WAV writer: {e}"))?;
        for &s in samples {
            let scaled = (s.clamp(-1.0, 1.0) * f32::from(i16::MAX)).round() as i16;
            writer
                .write_sample(scaled)
                .map_err(|e| format!("Failed to write WAV sample: {e}"))?;
        }
        writer
            .finalize()
            .map_err(|e| format!("Failed to finalize WAV: {e}"))?;
    }
    Ok(cursor.into_inner())
}

fn collect_audio_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_audio_files(&path, out);
        } else if let Some(ext) = path.extension().and_then(|e| e.to_str())
            && SUPPORTED_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str())
        {
            out.push(path);
        }
    }
}

fn read_audio_mono_f32(path: &Path, target_sr: u32) -> Result<Vec<f32>, String> {
    let raw = fs::read(path).map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
    if path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("wav"))
        && let Ok(pcm) = decode_wav_to_mono_at_rate(&raw, target_sr)
    {
        return Ok(pcm);
    }

    // Fallback via ffmpeg for mp3/flac/ogg/m4a/opus or non-standard WAV.
    let tmp_wav = std::env::temp_dir().join(format!(
        "visiglot_vt_decode_{}_{}.wav",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    let mut cmd = std::process::Command::new("ffmpeg");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let status = cmd
        .args([
            "-y",
            "-i",
            &path.to_string_lossy(),
            "-ac",
            "1",
            "-ar",
            &target_sr.to_string(),
            "-c:a",
            "pcm_s16le",
            &tmp_wav.to_string_lossy(),
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|e| format!("Failed invoking ffmpeg for {}: {e}", path.display()))?;
    if !status.success() {
        let _ = fs::remove_file(&tmp_wav);
        return Err(format!(
            "ffmpeg failed decoding {} (exit {:?})",
            path.display(),
            status.code()
        ));
    }
    let wav_bytes =
        fs::read(&tmp_wav).map_err(|e| format!("Failed reading temp decoded WAV: {e}"))?;
    let _ = fs::remove_file(&tmp_wav);
    decode_wav_to_mono_at_rate(&wav_bytes, target_sr)
}

fn write_jsonl(path: &Path, clips: &[DatasetClipMeta]) -> Result<(), String> {
    let mut content = String::new();
    for clip in clips {
        let line = json!({
            "audio": clip.path,
            "text": clip.text,
            "duration": clip.duration_sec,
        });
        content.push_str(&line.to_string());
        content.push('\n');
    }
    fs::write(path, content).map_err(|e| format!("Failed writing {}: {e}", path.display()))
}

fn write_manifest_and_splits(
    output_dir: &Path,
    report: &mut DatasetPrepReport,
    clips: &[DatasetClipMeta],
) -> Result<(), String> {
    let train_clips: Vec<DatasetClipMeta> =
        clips.iter().filter(|c| c.split == "train").cloned().collect();
    let val_clips: Vec<DatasetClipMeta> =
        clips.iter().filter(|c| c.split == "val").cloned().collect();
    report.kept_clips = clips.len();
    report.train_clips = train_clips.len();
    report.val_clips = val_clips.len();
    report.total_duration_sec = clips.iter().map(|c| c.duration_sec).sum();

    write_jsonl(&output_dir.join("train.jsonl"), &train_clips)?;
    write_jsonl(&output_dir.join("val.jsonl"), &val_clips)?;

    let manifest = json!({
        "report": &report,
        "clips": clips,
    });
    fs::write(
        output_dir.join("manifest.json"),
        serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("Failed writing manifest.json: {e}"))
}

pub fn list_dataset_clips(dataset_dir: &str) -> Result<Vec<DatasetClipMeta>, String> {
    let manifest_path = Path::new(dataset_dir.trim()).join("manifest.json");
    if !manifest_path.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed reading manifest.json: {e}"))?;
    let val: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Failed parsing manifest.json: {e}"))?;
    let clips_val = val.get("clips").cloned().unwrap_or_else(|| json!([]));
    serde_json::from_value(clips_val).map_err(|e| format!("Invalid clips in manifest.json: {e}"))
}

pub fn delete_dataset_clip(
    dataset_dir: &str,
    clip_path: &str,
) -> Result<Vec<DatasetClipMeta>, String> {
    let root = Path::new(dataset_dir.trim());
    let manifest_path = root.join("manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed reading manifest.json: {e}"))?;
    let mut val: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Failed parsing manifest.json: {e}"))?;
    let mut report: DatasetPrepReport = val
        .get("report")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let clips: Vec<DatasetClipMeta> = val
        .get("clips")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();

    let target_norm = Path::new(clip_path.trim());
    // Safety: only delete audio files located inside `<dataset_dir>/clips`.
    let clips_dir = root.join("clips");
    if let (Ok(canon_clips), Ok(canon_target)) =
        (fs::canonicalize(&clips_dir), fs::canonicalize(target_norm))
        && canon_target.starts_with(&canon_clips)
        && canon_target.is_file()
    {
        let _ = fs::remove_file(&canon_target);
    }

    let remaining: Vec<DatasetClipMeta> = clips
        .into_iter()
        .filter(|c| c.path != clip_path.trim())
        .collect();
    write_manifest_and_splits(root, &mut report, &remaining)?;
    val["report"] = serde_json::to_value(&report).map_err(|e| e.to_string())?;
    val["clips"] = serde_json::to_value(&remaining).map_err(|e| e.to_string())?;
    Ok(remaining)
}

/// Updates a single clip's transcript (and optional inline VoxCPM 2 style tags like
/// `(whispering, tense)`) in `manifest.json` and immediately regenerates `train.jsonl` / `val.jsonl`.
pub fn update_dataset_clip_text(
    dataset_dir: &str,
    clip_path: &str,
    new_text: &str,
) -> Result<Vec<DatasetClipMeta>, String> {
    let cleaned = new_text.trim();
    if cleaned.is_empty() {
        return Err("Transcript text cannot be empty.".to_string());
    }
    let root = Path::new(dataset_dir.trim());
    let manifest_path = root.join("manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed reading manifest.json: {e}"))?;
    let val: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Failed parsing manifest.json: {e}"))?;
    let mut report: DatasetPrepReport = val
        .get("report")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let mut clips: Vec<DatasetClipMeta> = val
        .get("clips")
        .cloned()
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();

    let target = clip_path.trim();
    let mut found = false;
    for clip in &mut clips {
        if clip.path == target {
            clip.text = cleaned.to_string();
            found = true;
            break;
        }
    }
    if !found {
        return Err(format!("Clip not found in manifest: {target}"));
    }

    write_manifest_and_splits(root, &mut report, &clips)?;
    Ok(clips)
}

pub fn prepare_dataset_with_progress<F>(
    cfg: &DatasetPrepConfig,
    audiocpp: &AudioCppState,
    settings_manager: Option<&std::sync::Arc<crate::config::SettingsManager>>,
    commercial_safe_mode: bool,
    cancel_flag: &AtomicBool,
    on_progress: F,
) -> Result<DatasetPrepReport, String>
where
    F: Fn(DatasetProgressEvent),
{
    if commercial_safe_mode && is_model_blocked_in_commercial_mode(&cfg.speaker_model) {
        return Err(format!(
            "Speaker model '{}' is blocked in commercial-safe mode.",
            cfg.speaker_model
        ));
    }

    let mut source_files = Vec::new();
    if !cfg.input_paths.is_empty() {
        for raw in &cfg.input_paths {
            let p = PathBuf::from(raw.trim());
            if p.is_dir() {
                collect_audio_files(&p, &mut source_files);
            } else if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| SUPPORTED_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
            {
                source_files.push(p);
            }
        }
        source_files.sort();
        source_files.dedup();
        if source_files.is_empty() {
            return Err("No supported audio files found in the selected paths.".to_string());
        }
    } else {
        let input_dir = PathBuf::from(cfg.input_dir.trim());
        if !input_dir.is_dir() {
            return Err(format!(
                "Input directory does not exist: {}",
                input_dir.display()
            ));
        }
        collect_audio_files(&input_dir, &mut source_files);
        source_files.sort();
        if source_files.is_empty() {
            return Err(format!(
                "No supported audio files found in {}",
                input_dir.display()
            ));
        }
    }
    let output_dir = PathBuf::from(cfg.output_dir.trim());
    let clips_dir = output_dir.join("clips");
    fs::create_dir_all(&clips_dir)
        .map_err(|e| format!("Failed creating output dir {}: {e}", clips_dir.display()))?;

    let target_sr = target_encoder_sample_rate(&cfg.target_model);

    let total_files = source_files.len();
    let mut report = DatasetPrepReport {
        output_dir: output_dir.to_string_lossy().into_owned(),
        train_jsonl_path: output_dir.join("train.jsonl").to_string_lossy().into_owned(),
        val_jsonl_path: output_dir.join("val.jsonl").to_string_lossy().into_owned(),
        manifest_path: output_dir.join("manifest.json").to_string_lossy().into_owned(),
        target_sample_rate: target_sr,
        source_files_scanned: total_files,
        ..Default::default()
    };

    on_progress(DatasetProgressEvent {
        stage: "starting".to_string(),
        file_index: 0,
        total_files,
        kept_clips: 0,
        candidate_segments: 0,
        percent: 0.0,
        message: format!("Found {total_files} source audio file(s)."),
    });

    // Optional speaker reference embedding from user-provided clean sample.
    let ref_embedding: Option<Vec<f32>> = if cfg.run_speaker_filter
        && let Some(ref ref_path) = cfg
            .reference_audio_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
    {
        match fs::read(ref_path) {
            Ok(bytes) => match audiocpp
                .lock()
                .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                .speaker_embedding(&cfg.speaker_model, &bytes, None, None)
            {
                Ok(emb) => Some(emb),
                Err(err) => {
                    report
                        .warnings
                        .push(format!("Speaker filter disabled (reference failed): {err}"));
                    None
                }
            },
            Err(err) => {
                report.warnings.push(format!(
                    "Could not read reference audio for speaker filter: {err}"
                ));
                None
            }
        }
    } else {
        None
    };

    let mut kept: Vec<DatasetClipMeta> = Vec::new();
    let mut clip_idx = 0usize;

    for (file_idx, src_path) in source_files.iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            return Err("Dataset preparation cancelled.".to_string());
        }
        let pct_base = (file_idx as f32 / total_files.max(1) as f32) * 100.0;
        on_progress(DatasetProgressEvent {
            stage: "processing".to_string(),
            file_index: file_idx + 1,
            total_files,
            kept_clips: kept.len(),
            candidate_segments: report.candidate_segments,
            percent: pct_base,
            message: format!(
                "Processing {} ({}/{})",
                src_path.file_name().and_then(|n| n.to_str()).unwrap_or("audio"),
                file_idx + 1,
                total_files
            ),
        });

        let raw_samples = match read_audio_mono_f32(src_path, target_sr) {
            Ok(s) => s,
            Err(err) => {
                report
                    .warnings
                    .push(format!("Skipped {}: {err}", src_path.display()));
                continue;
            }
        };

        // Optional commercial-safe M&E separation via DBS-TIGER DnR (Apache-2.0).
        // DBS strictly requires 44.1 kHz input; decode at 44.1 kHz and process in 45 s chunks
        // so long chapters never exceed HTTP/VRAM limits, then resample the speech stem down.
        let speech_samples = if cfg.run_me_separation {
            const DBS_SR: u32 = 44_100;
            const DBS_CHUNK_SAMPLES: usize = (DBS_SR as usize) * 45;
            match read_audio_mono_f32(src_path, DBS_SR) {
                Ok(raw_44k) => {
                    let mut separated = Vec::with_capacity(raw_samples.len());
                    let mut chunk_failed: Option<String> = None;
                    for chunk in raw_44k.chunks(DBS_CHUNK_SAMPLES) {
                        if cancel_flag.load(Ordering::SeqCst) {
                            return Err("Dataset preparation cancelled.".to_string());
                        }
                        if chunk.len() < (DBS_SR as usize) / 2 {
                            continue;
                        }
                        let res = encode_mono_pcm16_wav(chunk, DBS_SR).and_then(|wav| {
                            audiocpp
                                .lock()
                                .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                                .separate_audio("dbs-tiger-dnr", &wav, None, None)
                        });
                        match res {
                            Ok(outputs) => {
                                let chosen = outputs
                                    .iter()
                                    .find(|o| {
                                        let n = o.name.to_ascii_lowercase();
                                        n.contains("speech")
                                            || n.contains("dialog")
                                            || n.contains("vocal")
                                    })
                                    .or_else(|| outputs.first());
                                match chosen {
                                    Some(stem) => match decode_wav_to_mono_at_rate(
                                        &stem.wav_bytes,
                                        target_sr,
                                    ) {
                                        Ok(part) => separated.extend_from_slice(&part),
                                        Err(e) => {
                                            chunk_failed = Some(e);
                                            break;
                                        }
                                    },
                                    None => {
                                        chunk_failed =
                                            Some("DBS returned empty stem list".to_string());
                                        break;
                                    }
                                }
                            }
                            Err(err) => {
                                chunk_failed = Some(err);
                                break;
                            }
                        }
                    }
                    if let Some(err) = chunk_failed {
                        report.warnings.push(format!(
                            "M&E separation skipped for {} ({err})",
                            src_path.display()
                        ));
                        raw_samples
                    } else if separated.is_empty() {
                        raw_samples
                    } else {
                        separated
                    }
                }
                Err(err) => {
                    report.warnings.push(format!(
                        "M&E separation decode at 44.1 kHz failed for {} ({err})",
                        src_path.display()
                    ));
                    raw_samples
                }
            }
        } else {
            raw_samples
        };

        let segments = segment_speech_rms(
            &speech_samples,
            target_sr,
            cfg.min_clip_sec,
            cfg.max_clip_sec,
            cfg.padding_ms,
            850,
        );
        report.candidate_segments += segments.len();

        for (start, end) in segments {
            if cancel_flag.load(Ordering::SeqCst) {
                return Err("Dataset preparation cancelled.".to_string());
            }
            let mut seg = speech_samples[start..end].to_vec();
            let duration_sec = seg.len() as f32 / target_sr as f32;
            if duration_sec < cfg.min_clip_sec || duration_sec > cfg.max_clip_sec + 1.0 {
                report.rejected_duration += 1;
                continue;
            }
            if has_excessive_clipping(&seg) {
                report.rejected_clipping += 1;
                continue;
            }

            let snr_db = estimate_snr_db(&seg, target_sr);
            normalize_dbfs_capped(&mut seg, TARGET_DBFS, GAIN_CAP_DB);

            let mut wav_bytes = match encode_mono_pcm16_wav(&seg, target_sr) {
                Ok(b) => b,
                Err(_) => continue,
            };

            // Optional denoise only on low-SNR clips to preserve breath/raspy acting timbre.
            // Bind the lock result before `if let` so the MutexGuard drops immediately.
            if cfg.run_denoise_low_snr && snr_db < 14.0 {
                let enhance_res = audiocpp
                    .lock()
                    .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                    .enhance_audio("mossformer2-se-48k", &wav_bytes, None, None);
                if let Ok(denoised) = enhance_res
                    && let Ok(mut d_samples) = decode_wav_to_mono_at_rate(&denoised, target_sr)
                {
                    normalize_dbfs_capped(&mut d_samples, TARGET_DBFS, GAIN_CAP_DB);
                    if let Ok(re_wav) = encode_mono_pcm16_wav(&d_samples, target_sr) {
                        wav_bytes = re_wav;
                    }
                }
            }

            // Optional speaker identity similarity gate via ReDimNet2+ / WeSpeaker.
            // Checks both full-clip embedding and overlapping 2 s sub-windows to catch mid-clip overlap.
            // Bind `spk_res` before `match` — otherwise the temporary MutexGuard lives across the
            // match arms and self-deadlocks on the sub-window `audiocpp.lock()` call!
            let sim = if let Some(ref ref_emb) = ref_embedding {
                let spk_res = audiocpp
                    .lock()
                    .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                    .speaker_embedding(&cfg.speaker_model, &wav_bytes, None, None);
                match spk_res {
                    Ok(emb) => {
                        let mut worst_sim = cosine_similarity(ref_emb, &emb);
                        if worst_sim.is_some_and(|v| v < cfg.speaker_similarity_threshold) {
                            report.rejected_speaker_sim += 1;
                            continue;
                        }
                        if cfg.run_speaker_subwindow_check && duration_sec >= 3.2 {
                            let sub_windows =
                                extract_sub_windows(&seg, target_sr, 2.0, 1.0, 8);
                            let mut overlap_detected = false;
                            if sub_windows.len() > 1 {
                                for win in sub_windows {
                                    let Ok(win_wav) = encode_mono_pcm16_wav(win, target_sr) else {
                                        continue;
                                    };
                                    let win_emb = audiocpp
                                        .lock()
                                        .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                                        .speaker_embedding(&cfg.speaker_model, &win_wav, None, None);
                                    if let Ok(we) = win_emb
                                        && let Some(ws) = cosine_similarity(ref_emb, &we)
                                    {
                                        worst_sim = Some(worst_sim.map_or(ws, |cur| cur.min(ws)));
                                        if ws < cfg.speaker_similarity_threshold {
                                            overlap_detected = true;
                                            break;
                                        }
                                    }
                                }
                            }
                            if overlap_detected {
                                report.rejected_speaker_overlap += 1;
                                continue;
                            }
                        }
                        worst_sim
                    }
                    Err(err) => {
                        report
                            .warnings
                            .push(format!("Speaker embedding failed on clip {clip_idx}: {err}"));
                        None
                    }
                }
            } else {
                None
            };

            clip_idx += 1;
            let clip_path = clips_dir.join(format!("clip_{clip_idx:05}.wav"));
            if let Err(err) = fs::write(&clip_path, &wav_bytes) {
                report
                    .warnings
                    .push(format!("Failed writing {}: {err}", clip_path.display()));
                continue;
            }

            let lang_opt = cfg
                .language
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("auto"));
            let effective_asr =
                super::resolve_effective_asr_model(&cfg.asr_model, lang_opt, settings_manager);
            let raw_text = match super::transcribe_clip_with_asr(
                &clip_path,
                &effective_asr,
                lang_opt,
                audiocpp,
                settings_manager,
            ) {
                Ok(t) => t,
                Err(err) => {
                    let _ = fs::remove_file(&clip_path);
                    report
                        .warnings
                        .push(format!("ASR failed on clip {clip_idx}: {err}"));
                    continue;
                }
            };

            let cleaned = if cfg.strip_bracket_tags {
                strip_non_speech_tags(&raw_text)
            } else {
                raw_text.trim().to_string()
            };
            if cleaned.is_empty() {
                let _ = fs::remove_file(&clip_path);
                report.rejected_empty_text += 1;
                continue;
            }
            if !is_speaking_rate_plausible(&cleaned, duration_sec) {
                let _ = fs::remove_file(&clip_path);
                report.rejected_asr_rate += 1;
                continue;
            }

            // Optional Dual-ASR agreement check to reject noisy or hallucinated transcriptions.
            if let Some(sec_req) = cfg
                .secondary_asr_model
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("none"))
            {
                let sec_model = super::resolve_effective_asr_model(sec_req, lang_opt, settings_manager);
                if !sec_model.eq_ignore_ascii_case(&effective_asr) {
                    match super::transcribe_clip_with_asr(
                        &clip_path,
                        &sec_model,
                        lang_opt,
                        audiocpp,
                        settings_manager,
                    ) {
                        Ok(sec_raw) => {
                            let sec_cleaned = if cfg.strip_bracket_tags {
                                strip_non_speech_tags(&sec_raw)
                            } else {
                                sec_raw.trim().to_string()
                            };
                            let disagreement = super::qa::compute_wer(&cleaned, &sec_cleaned);
                            let max_wer = cfg.dual_asr_max_wer.clamp(0.02, 0.80);
                            if disagreement > max_wer {
                                let _ = fs::remove_file(&clip_path);
                                report.rejected_dual_asr += 1;
                                continue;
                            }
                        }
                        Err(err) => {
                            report.warnings.push(format!(
                                "Secondary ASR ({sec_model}) skipped on clip {clip_idx}: {err}"
                            ));
                        }
                    }
                }
            }

            kept.push(DatasetClipMeta {
                path: clip_path.to_string_lossy().into_owned(),
                text: cleaned,
                duration_sec,
                snr_db,
                speaker_similarity: sim,
                split: "train".to_string(),
            });
        }
    }

    let (_train_count, val_count) = split_train_val(kept.len(), cfg.val_ratio);
    if val_count > 0 {
        let step = (kept.len() as f64 / val_count as f64).max(1.0);
        let mut assigned = 0usize;
        let mut pos = step / 2.0;
        while assigned < val_count {
            let idx = (pos.floor() as usize).min(kept.len() - 1);
            if kept[idx].split != "val" {
                kept[idx].split = "val".to_string();
                assigned += 1;
            }
            pos += step;
            if pos >= kept.len() as f64 {
                pos = 0.0;
            }
        }
    }

    if let Some(best) = select_best_reference_clip(&kept) {
        report.best_reference_path = Some(best.path.clone());
        report.best_reference_text = Some(best.text.clone());
    }
    write_manifest_and_splits(&output_dir, &mut report, &kept)?;

    on_progress(DatasetProgressEvent {
        stage: "completed".to_string(),
        file_index: total_files,
        total_files,
        kept_clips: report.kept_clips,
        candidate_segments: report.candidate_segments,
        percent: 100.0,
        message: format!("Done: kept {} clips.", report.kept_clips),
    });

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_non_commercial_and_unverified_models() {
        assert!(is_model_blocked_in_commercial_mode("dialogue-sidon2"));
        assert!(is_model_blocked_in_commercial_mode("bs-roformer-ep368"));
        assert!(!is_model_blocked_in_commercial_mode("dbs-tiger-dnr"));
        assert!(!is_model_blocked_in_commercial_mode("redimnet2-plus-lmft"));
    }

    #[test]
    fn enforces_sample_rates_per_engine() {
        assert_eq!(target_encoder_sample_rate("voxcpm2"), 16_000);
        assert_eq!(target_encoder_sample_rate("openbmb/VoxCPM2"), 16_000);
        assert_eq!(target_encoder_sample_rate("voxcpm1"), 16_000);
        assert_eq!(target_encoder_sample_rate("voxcpm1.5"), 44_100);
        assert_eq!(target_encoder_sample_rate("chatterbox"), 16_000);
        assert_eq!(target_encoder_sample_rate("cosyvoice3"), 16_000);
        assert_eq!(target_encoder_sample_rate("qwen3-asr"), 16_000);
        assert_eq!(target_encoder_sample_rate("audio-flamingo"), 16_000);
        assert_eq!(target_encoder_sample_rate("qwen3-tts-0.6b-base"), 24_000);
        assert_eq!(target_encoder_sample_rate("qwen3-tts-1.7b-base"), 24_000);
        assert_eq!(target_encoder_sample_rate("omnivoice"), 24_000);
        assert_eq!(target_encoder_sample_rate("f5-tts"), 24_000);
        assert_eq!(target_encoder_sample_rate("outetts-1.0"), 24_000);
        assert_eq!(target_encoder_sample_rate("vibevoice"), 24_000);
        assert_eq!(target_encoder_sample_rate("zonos3-mini"), 44_100);
        assert_eq!(target_encoder_sample_rate("fish-s2-pro"), 44_100);
        assert_eq!(target_encoder_sample_rate("fish-drama3"), 44_100);
        assert_eq!(target_encoder_sample_rate("yue2"), 44_100);
        assert_eq!(target_encoder_sample_rate("irodori-tts-v5"), 48_000);
        assert_eq!(target_encoder_sample_rate("ace-step-1.5"), 48_000);
        assert_eq!(target_encoder_sample_rate("ace-music-v1-flash"), 48_000);
    }

    #[test]
    fn detects_excessive_digital_clipping() {
        let clean = vec![0.1, 0.995, 0.995, 0.2, 0.0];
        assert!(!has_excessive_clipping(&clean));

        let clipped = vec![0.1, 0.995, 0.996, 0.999, -0.995, 1.0, 0.0];
        assert!(has_excessive_clipping(&clipped));
    }

    #[test]
    fn normalizes_with_gain_cap() {
        let mut quiet = vec![0.01_f32; 1600];
        normalize_dbfs_capped(&mut quiet, -20.0, 3.0);
        let after_db = 20.0 * rms(&quiet).log10();
        assert!((after_db - (-37.0)).abs() < 0.2, "got {after_db}");
    }

    #[test]
    fn computes_cosine_similarity_and_strips_tags() {
        let sim = cosine_similarity(&[1.0, 0.0], &[1.0, 0.0]).expect("sim");
        assert!((sim - 1.0).abs() < 1e-5);
        assert!(cosine_similarity(&[1.0], &[1.0, 2.0]).is_none());

        assert_eq!(
            strip_non_speech_tags("[angry] Wait (whisper) right there!"),
            "Wait right there!"
        );
    }

    #[test]
    fn validates_speaking_rate_and_split() {
        assert!(is_speaking_rate_plausible("To jest normalne zdanie.", 2.0));
        assert!(!is_speaking_rate_plausible("a", 5.0));
        assert!(!is_speaking_rate_plausible("a".repeat(200).as_str(), 1.0));
        assert_eq!(split_train_val(20, 0.05), (19, 1));
        assert_eq!(split_train_val(100, 0.05), (95, 5));
        assert_eq!(split_train_val(2, 0.05), (2, 0));
    }

    #[test]
    fn deletes_clip_and_rewrites_manifest_and_jsonl() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let clips_dir = tmp.path().join("clips");
        fs::create_dir_all(&clips_dir).expect("mkdir");
        let p1 = clips_dir.join("clip_00001.wav");
        let p2 = clips_dir.join("clip_00002.wav");
        fs::write(&p1, b"wav1").expect("w1");
        fs::write(&p2, b"wav2").expect("w2");

        let clips = vec![
            DatasetClipMeta {
                path: p1.to_string_lossy().into_owned(),
                text: "Pierwszy klip.".to_string(),
                duration_sec: 3.5,
                snr_db: 22.0,
                speaker_similarity: Some(0.85),
                split: "train".to_string(),
            },
            DatasetClipMeta {
                path: p2.to_string_lossy().into_owned(),
                text: "Drugi klip.".to_string(),
                duration_sec: 4.0,
                snr_db: 20.0,
                speaker_similarity: Some(0.81),
                split: "val".to_string(),
            },
        ];
        let mut report = DatasetPrepReport {
            output_dir: tmp.path().to_string_lossy().into_owned(),
            ..Default::default()
        };
        write_manifest_and_splits(tmp.path(), &mut report, &clips).expect("write manifest");

        let remaining = delete_dataset_clip(&tmp.path().to_string_lossy(), &p2.to_string_lossy())
            .expect("delete");
        assert_eq!(remaining.len(), 1);
        assert!(!p2.exists());
        assert!(p1.exists());
    }

    #[test]
    fn hysteresis_vad_preserves_soft_tail_and_subwindows_overlap() {
        let sr = 16_000_u32;
        let mut samples = vec![0.0_f32; sr as usize]; // 1s lead silence
        // 2s strong speech + 0.4s soft tail (above exit threshold, below enter threshold)
        samples.extend(std::iter::repeat_n(0.25_f32, (2.0 * sr as f32) as usize));
        samples.extend(std::iter::repeat_n(0.015_f32, (0.4 * sr as f32) as usize));
        samples.extend(std::iter::repeat_n(0.0_f32, sr as usize));

        let ranges = segment_speech_rms(&samples, sr, 1.5, 10.0, 0, 200);
        assert_eq!(ranges.len(), 1);
        let dur_sec = (ranges[0].1 - ranges[0].0) as f32 / sr as f32;
        assert!(dur_sec >= 2.25, "expected soft tail retained, got {dur_sec}");

        let clip_5s = vec![0.1_f32; (5.0 * sr as f32) as usize];
        let wins = extract_sub_windows(&clip_5s, sr, 2.0, 1.0, 8);
        assert_eq!(wins.len(), 4);
        assert!(wins.iter().all(|w| w.len() == (2.0 * sr as f32) as usize));
    }

    #[test]
    fn updates_clip_transcript_and_rewrites_jsonl() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let clips_dir = tmp.path().join("clips");
        fs::create_dir_all(&clips_dir).expect("mkdir");
        let p1 = clips_dir.join("clip_00001.wav");
        fs::write(&p1, b"wav1").expect("w1");

        let clips = vec![DatasetClipMeta {
            path: p1.to_string_lossy().into_owned(),
            text: "To nie może się skończyć.".to_string(),
            duration_sec: 3.2,
            snr_db: 21.0,
            speaker_similarity: Some(0.84),
            split: "train".to_string(),
        }];
        let mut report = DatasetPrepReport {
            output_dir: tmp.path().to_string_lossy().into_owned(),
            ..Default::default()
        };
        write_manifest_and_splits(tmp.path(), &mut report, &clips).expect("write manifest");

        let updated = update_dataset_clip_text(
            &tmp.path().to_string_lossy(),
            &p1.to_string_lossy(),
            "(whispering, tense) To nie może się skończyć.",
        )
        .expect("update");
        assert_eq!(updated[0].text, "(whispering, tense) To nie może się skończyć.");
        let jsonl = fs::read_to_string(tmp.path().join("train.jsonl")).expect("read jsonl");
        assert!(jsonl.contains("(whispering, tense)"));
        assert!(update_dataset_clip_text(&tmp.path().to_string_lossy(), &p1.to_string_lossy(), "   ").is_err());
    }

    #[test]
    fn splits_long_speech_at_pause_valley_and_picks_best_reference() {
        let sr = 16_000_u32;
        let mut samples = Vec::new();
        // 6.0s loud speech, 0.24s soft valley (short enough to be merged), 5.0s loud speech
        samples.extend(std::iter::repeat_n(0.25_f32, (6.0 * sr as f32) as usize));
        samples.extend(std::iter::repeat_n(0.008_f32, (0.24 * sr as f32) as usize));
        samples.extend(std::iter::repeat_n(0.25_f32, (5.0 * sr as f32) as usize));

        let ranges = segment_speech_rms(&samples, sr, 3.0, 8.0, 0, 350);
        assert_eq!(ranges.len(), 2, "expected valley split into 2 segments, got {ranges:?}");
        let first_end_sec = ranges[0].1 as f32 / sr as f32;
        assert!(
            (5.95..=6.30).contains(&first_end_sec),
            "expected split inside 6.0-6.24s valley, got {first_end_sec:.2}s"
        );

        let clips = vec![
            DatasetClipMeta {
                path: "short.wav".to_string(),
                text: "Krótkie zdanie testowe.".to_string(),
                duration_sec: 3.1,
                snr_db: 35.0,
                speaker_similarity: Some(0.95),
                split: "train".to_string(),
            },
            DatasetClipMeta {
                path: "ideal.wav".to_string(),
                text: "Wieczorem przy starej ulicy zapala się dwanaście jasnych latarni i robi się spokojnie.".to_string(),
                duration_sec: 8.5,
                snr_db: 28.0,
                speaker_similarity: Some(0.90),
                split: "train".to_string(),
            },
        ];
        assert_eq!(
            select_best_reference_clip(&clips).map(|c| c.path.as_str()),
            Some("ideal.wav")
        );
    }

    #[test]
    #[ignore = "Manual real-audio integration harness; set VISIGLOT_REAL_INPUT_DIR, VISIGLOT_REAL_OUTPUT_DIR, VISIGLOT_MODELS_DIR"]
    fn real_dataset_prep_smoke_harness() {
        let input_dir = std::env::var("VISIGLOT_REAL_INPUT_DIR").expect("VISIGLOT_REAL_INPUT_DIR");
        let output_dir = std::env::var("VISIGLOT_REAL_OUTPUT_DIR").expect("VISIGLOT_REAL_OUTPUT_DIR");
        let models_dir = std::env::var("VISIGLOT_MODELS_DIR").expect("VISIGLOT_MODELS_DIR");
        let ref_wav = std::env::var("VISIGLOT_REAL_REF_WAV").ok();
        let speaker_model = std::env::var("VISIGLOT_SPEAKER_MODEL")
            .unwrap_or_else(|_| "wespeaker-resnet34-lm".to_string());
        let run_me_sep = std::env::var("VISIGLOT_RUN_ME_SEP")
            .map(|v| v != "0" && !v.eq_ignore_ascii_case("false"))
            .unwrap_or(true);
        let run_denoise = std::env::var("VISIGLOT_RUN_DENOISE")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        let lang = std::env::var("VISIGLOT_LANG").unwrap_or_else(|_| "pl".to_string());
        let spk_thresh: f32 = std::env::var("VISIGLOT_SPK_THRESH")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0.60);
        let target_model =
            std::env::var("VISIGLOT_TARGET_MODEL").unwrap_or_else(|_| "voxcpm2".to_string());

        let audiocpp = crate::audiocpp::new_state();
        {
            let mut srv = audiocpp.lock().expect("lock audiocpp");
            srv.set_paths(None, Some(PathBuf::from(&models_dir)));
            srv.set_server_limits(4, 300);
        }

        let cfg = DatasetPrepConfig {
            input_dir,
            input_paths: Vec::new(),
            output_dir: output_dir.clone(),
            reference_audio_path: ref_wav,
            target_model,
            run_me_separation: run_me_sep,
            run_denoise_low_snr: run_denoise,
            run_speaker_filter: true,
            run_speaker_subwindow_check: true,
            speaker_similarity_threshold: spk_thresh,
            secondary_asr_model: None,
            dual_asr_max_wer: 0.15,
            min_clip_sec: 3.0,
            max_clip_sec: 15.0,
            padding_ms: 250,
            val_ratio: 0.05,
            language: Some(lang),
            asr_model: "qwen3-asr".to_string(),
            speaker_model,
            strip_bracket_tags: false,
            commercial_safe_mode: Some(true),
        };

        let t0 = std::time::Instant::now();
        let cancel = AtomicBool::new(false);
        let report = prepare_dataset_with_progress(&cfg, &audiocpp, None, true, &cancel, |ev| {
            println!(
                "[PROGRESS] {:.0}% stage={} file={}/{} kept={} cand={} msg={}",
                ev.percent,
                ev.stage,
                ev.file_index,
                ev.total_files,
                ev.kept_clips,
                ev.candidate_segments,
                ev.message
            );
        })
        .expect("prepare_dataset_with_progress");
        let elapsed = t0.elapsed();

        println!("=== REAL DATASET REPORT ({:.2}s) ===", elapsed.as_secs_f64());
        println!("{}", serde_json::to_string_pretty(&report).expect("json"));

        let clips = list_dataset_clips(&output_dir).expect("list clips");
        if let Some(best) = select_best_reference_clip(&clips) {
            println!(
                "BEST_REF: path={} dur={:.2}s snr={:.1}dB sim={:?} text={}",
                best.path, best.duration_sec, best.snr_db, best.speaker_similarity, best.text
            );
        }
        for c in clips.iter().take(5) {
            println!(
                "SAMPLE [{}]: dur={:.2}s snr={:.1}dB sim={:?} text={}",
                c.split, c.duration_sec, c.snr_db, c.speaker_similarity, c.text
            );
        }
        let mut srv = audiocpp.lock().expect("lock stop");
        srv.stop();
    }
}
