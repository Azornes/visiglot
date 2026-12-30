use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::json;

use crate::{
    audiocpp::AudioCppState,
    speech::transcribe_worker::decode_wav_to_mono_at_rate,
};

use super::{DatasetClipMeta, DatasetPrepConfig, DatasetPrepReport};

const SUPPORTED_EXTENSIONS: &[&str] = &["wav", "flac", "mp3", "ogg", "m4a", "opus"];
const CLIPPING_ABS_THRESHOLD: f32 = 0.99;
const MAX_CONSECUTIVE_CLIPPED: usize = 4;
const TARGET_DBFS: f32 = -20.0;
const GAIN_CAP_DB: f32 = 3.0;
const MIN_CHARS_PER_SEC: f32 = 4.0;
const MAX_CHARS_PER_SEC: f32 = 28.0;

/// Returns the mandatory AudioVAE encoder sample rate for the given target model.
/// VoxCPM 2 encodes via 16 kHz AudioVAE even though its decoder outputs 48 kHz.
pub fn target_encoder_sample_rate(target_model: &str) -> u32 {
    let lower = target_model.to_ascii_lowercase();
    if lower.contains("qwen3") {
        24_000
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

/// Simple prosody-aware energy VAD that segments mono PCM into `(start, end)` sample ranges.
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
    let noise_floor = sorted[((sorted.len() - 1) * 15) / 100];
    let peak = sorted[((sorted.len() - 1) * 95) / 100];
    let threshold = (noise_floor * 3.0).max(peak * 0.08).max(0.008);

    let mut raw_ranges: Vec<(usize, usize)> = Vec::new();
    let mut in_speech = false;
    let mut start_frame = 0usize;
    for (idx, &e) in frame_energies.iter().enumerate() {
        if e >= threshold && !in_speech {
            in_speech = true;
            start_frame = idx;
        } else if e < threshold && in_speech {
            in_speech = false;
            raw_ranges.push((start_frame * frame_len, (idx * frame_len).min(samples.len())));
        }
    }
    if in_speech {
        raw_ranges.push((start_frame * frame_len, samples.len()));
    }

    let merge_gap_samples = (sample_rate as usize) * (merge_gap_ms as usize) / 1000;
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for (s, e) in raw_ranges {
        if let Some(last) = merged.last_mut()
            && s.saturating_sub(last.1) <= merge_gap_samples
        {
            last.1 = e;
            continue;
        }
        merged.push((s, e));
    }

    let pad_samples = (sample_rate as usize) * (padding_ms as usize) / 1000;
    let min_samples = (min_sec.max(0.5) * sample_rate as f32) as usize;
    let max_samples = (max_sec.max(min_sec + 1.0) * sample_rate as f32) as usize;
    let mut final_ranges = Vec::new();

    for (s, e) in merged {
        let mut cursor = s;
        while cursor < e {
            let chunk_end = (cursor + max_samples).min(e);
            if chunk_end.saturating_sub(cursor) >= min_samples {
                let padded_start = cursor.saturating_sub(pad_samples);
                let padded_end = (chunk_end + pad_samples).min(samples.len());
                final_ranges.push((padded_start, padded_end));
            }
            if chunk_end == e {
                break;
            }
            cursor = chunk_end;
        }
    }

    final_ranges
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
    let pcm = decode_wav_to_mono_at_rate(&wav_bytes, target_sr)?;
    Ok(pcm)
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

pub fn prepare_dataset(
    cfg: &DatasetPrepConfig,
    audiocpp: &AudioCppState,
) -> Result<DatasetPrepReport, String> {
    let input_dir = PathBuf::from(cfg.input_dir.trim());
    if !input_dir.is_dir() {
        return Err(format!(
            "Input directory does not exist: {}",
            input_dir.display()
        ));
    }
    let output_dir = PathBuf::from(cfg.output_dir.trim());
    let clips_dir = output_dir.join("clips");
    fs::create_dir_all(&clips_dir)
        .map_err(|e| format!("Failed creating output dir {}: {e}", clips_dir.display()))?;

    let target_sr = target_encoder_sample_rate(&cfg.target_model);
    let mut source_files = Vec::new();
    collect_audio_files(&input_dir, &mut source_files);
    source_files.sort();
    if source_files.is_empty() {
        return Err(format!(
            "No supported audio files found in {}",
            input_dir.display()
        ));
    }

    let mut report = DatasetPrepReport {
        output_dir: output_dir.to_string_lossy().into_owned(),
        train_jsonl_path: output_dir.join("train.jsonl").to_string_lossy().into_owned(),
        val_jsonl_path: output_dir.join("val.jsonl").to_string_lossy().into_owned(),
        manifest_path: output_dir.join("manifest.json").to_string_lossy().into_owned(),
        target_sample_rate: target_sr,
        source_files_scanned: source_files.len(),
        ..Default::default()
    };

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
                report
                    .warnings
                    .push(format!("Could not read reference audio for speaker filter: {err}"));
                None
            }
        }
    } else {
        None
    };

    let mut kept: Vec<DatasetClipMeta> = Vec::new();
    let mut clip_idx = 0usize;

    for src_path in &source_files {
        let raw_samples = match read_audio_mono_f32(src_path, target_sr) {
            Ok(s) => s,
            Err(err) => {
                report
                    .warnings
                    .push(format!("Skipped {}: {err}", src_path.display()));
                continue;
            }
        };

        // Optional commercial-safe M&E separation via DBS-TIGER DnR.
        let speech_samples = if cfg.run_me_separation {
            match encode_mono_pcm16_wav(&raw_samples, target_sr).and_then(|wav| {
                audiocpp
                    .lock()
                    .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                    .separate_audio("dbs-tiger-dnr", &wav, None, None)
            }) {
                Ok(outputs) => {
                    let chosen = outputs
                        .iter()
                        .find(|o| {
                            let n = o.name.to_ascii_lowercase();
                            n.contains("speech") || n.contains("dialog") || n.contains("vocal")
                        })
                        .or_else(|| outputs.first());
                    match chosen {
                        Some(stem) => decode_wav_to_mono_at_rate(&stem.wav_bytes, target_sr)
                            .unwrap_or(raw_samples),
                        None => raw_samples,
                    }
                }
                Err(err) => {
                    report.warnings.push(format!(
                        "M&E separation skipped for {} ({err})",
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
            350,
        );
        report.candidate_segments += segments.len();

        for (start, end) in segments {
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
            if cfg.run_denoise_low_snr && snr_db < 14.0 {
                if let Ok(denoised) = audiocpp
                    .lock()
                    .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                    .enhance_audio("mossformer2-se-48k", &wav_bytes, None, None)
                    && let Ok(mut d_samples) = decode_wav_to_mono_at_rate(&denoised, target_sr)
                {
                    normalize_dbfs_capped(&mut d_samples, TARGET_DBFS, GAIN_CAP_DB);
                    if let Ok(re_wav) = encode_mono_pcm16_wav(&d_samples, target_sr) {
                        wav_bytes = re_wav;
                    }
                }
            }

            // Optional speaker identity similarity gate via ReDimNet2+ / WeSpeaker.
            let sim = if let Some(ref ref_emb) = ref_embedding {
                match audiocpp
                    .lock()
                    .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                    .speaker_embedding(&cfg.speaker_model, &wav_bytes, None, None)
                {
                    Ok(emb) => {
                        let s = cosine_similarity(ref_emb, &emb);
                        if s.is_some_and(|v| v < cfg.speaker_similarity_threshold) {
                            report.rejected_speaker_sim += 1;
                            continue;
                        }
                        s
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
            let raw_text = match audiocpp
                .lock()
                .map_err(|_| "audio.cpp mutex poisoned".to_string())?
                .transcribe(&clip_path, &cfg.asr_model, lang_opt, None, None, None)
            {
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

            report.total_duration_sec += duration_sec;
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

    let (train_count, val_count) = split_train_val(kept.len(), cfg.val_ratio);
    // Deterministic stride selection so validation covers the full recording timeline.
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

    let train_clips: Vec<DatasetClipMeta> =
        kept.iter().filter(|c| c.split == "train").cloned().collect();
    let val_clips: Vec<DatasetClipMeta> =
        kept.iter().filter(|c| c.split == "val").cloned().collect();

    write_jsonl(Path::new(&report.train_jsonl_path), &train_clips)?;
    write_jsonl(Path::new(&report.val_jsonl_path), &val_clips)?;

    report.kept_clips = kept.len();
    report.train_clips = train_count;
    report.val_clips = val_count;

    let manifest = json!({
        "report": &report,
        "clips": &kept,
    });
    fs::write(
        &report.manifest_path,
        serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?,
    )
    .map_err(|e| format!("Failed writing manifest.json: {e}"))?;

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_16khz_for_voxcpm2_and_24khz_for_qwen3() {
        assert_eq!(target_encoder_sample_rate("voxcpm2"), 16_000);
        assert_eq!(target_encoder_sample_rate("openbmb/VoxCPM2"), 16_000);
        assert_eq!(target_encoder_sample_rate("qwen3-tts-1.7b-base"), 24_000);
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
        // Original is -40 dBFS; capped +3 dB must land at -37 dBFS (not -20 dBFS).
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
}
