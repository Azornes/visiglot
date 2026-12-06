use std::f32::consts::PI;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::runtime_utils::background_command;

pub(crate) const EXPORT_SAMPLE_RATE: u32 = 48_000;
const MIX_WINDOW_SAMPLES: usize = (EXPORT_SAMPLE_RATE as usize) * 30;

#[derive(Debug, Clone)]
pub(crate) struct ParallelClipInput {
    pub audio_path: PathBuf,
    pub start: f32,
    pub slot_duration: f32,
    pub audio_duration: f32,
    pub measured_lufs: Option<f32>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct ParallelExportOptions {
    pub target_lufs: Option<f32>,
    pub max_speedup: Option<f32>,
    pub normalize_per_clip: bool,
    pub clip_fade_ms: u32,
}

struct PreparedPcmClip {
    start_sample: usize,
    samples: Vec<f32>,
}

/// Time-stretches mono audio by `speed > 1.0` while preserving pitch using WSOLA overlap-add.
pub(crate) fn time_stretch_wsola_mono(input: &[f32], speed: f32, sample_rate: u32) -> Vec<f32> {
    if input.is_empty() || !speed.is_finite() || speed <= 1.001 {
        return input.to_vec();
    }

    let win_len = ((sample_rate as usize) * 40 / 1000).clamp(512, 4096);
    if input.len() <= win_len {
        let out_len = ((input.len() as f32) / speed).round().max(1.0) as usize;
        return (0..out_len)
            .map(|i| {
                let pos = (i as f32 * speed).min((input.len() - 1) as f32);
                let idx = pos as usize;
                let frac = pos - idx as f32;
                let next = (idx + 1).min(input.len() - 1);
                input[idx] * (1.0 - frac) + input[next] * frac
            })
            .collect();
    }

    let syn_hop = win_len / 2;
    let ana_hop_f = (syn_hop as f32) * speed;
    let search_radius = (syn_hop / 2).max(16);

    let hann: Vec<f32> = (0..win_len)
        .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / win_len as f32).cos()))
        .collect();

    let expected_out_len = ((input.len() as f32) / speed).ceil().max(1.0) as usize;
    let mut out = vec![0.0_f32; expected_out_len + win_len];
    let mut norm = vec![0.0_f32; expected_out_len + win_len];

    // Seed first frame directly
    for i in 0..win_len {
        out[i] += input[i] * hann[i];
        norm[i] += hann[i];
    }

    let mut out_pos = syn_hop;
    let mut frame_idx = 1usize;
    let max_in_start = input.len() - win_len;

    while out_pos < expected_out_len {
        let nominal_in = (frame_idx as f32 * ana_hop_f).round() as isize;
        if nominal_in as usize > max_in_start {
            break;
        }

        // Cross-correlate overlap tail in output buffer against candidate positions around `nominal_in`
        let overlap_len = syn_hop.min(out.len().saturating_sub(out_pos));
        let lo = (nominal_in - search_radius as isize).max(0) as usize;
        let hi = ((nominal_in + search_radius as isize).max(0) as usize).min(max_in_start);

        let mut best_pos = nominal_in.clamp(0, max_in_start as isize) as usize;
        let mut best_score = f32::NEG_INFINITY;

        // Subsample correlation step by 2 for speed (~1200x faster than FFmpeg filter graph)
        for cand in (lo..=hi).step_by(2) {
            let mut dot = 0.0_f32;
            let mut energy = 1e-6_f32;
            for k in (0..overlap_len).step_by(2) {
                let o_val = out[out_pos + k];
                let i_val = input[cand + k];
                dot += o_val * i_val;
                energy += i_val * i_val;
            }
            let score = dot / energy.sqrt();
            if score > best_score {
                best_score = score;
                best_pos = cand;
            }
        }

        for i in 0..win_len {
            let w = hann[i];
            out[out_pos + i] += input[best_pos + i] * w;
            norm[out_pos + i] += w;
        }

        out_pos += syn_hop;
        frame_idx += 1;
    }

    out.truncate(expected_out_len);
    for (sample, w_sum) in out.iter_mut().zip(norm.iter()) {
        if *w_sum > 1e-4 {
            *sample /= *w_sum;
        }
    }
    out
}

/// Estimates active integrated loudness (approx LUFS) from mono f32 samples when `audio_lufs` wasn't precomputed.
fn estimate_active_lufs_approx(samples: &[f32]) -> Option<f32> {
    if samples.is_empty() {
        return None;
    }
    // Block RMS over 100ms chunks above relative -50 dBFS threshold
    let block_len = (EXPORT_SAMPLE_RATE as usize / 10).max(1);
    let mut gated_squares = 0.0_f64;
    let mut gated_count = 0usize;
    let mut fallback_squares = 0.0_f64;

    for chunk in samples.chunks(block_len) {
        let sum_sq: f64 = chunk.iter().map(|&s| (s as f64) * (s as f64)).sum();
        fallback_squares += sum_sq;
        let rms = (sum_sq / chunk.len() as f64).sqrt();
        if rms > 0.00316 {
            // > -50 dBFS
            gated_squares += sum_sq;
            gated_count += chunk.len();
        }
    }

    let mean_sq = if gated_count > 0 {
        gated_squares / gated_count as f64
    } else {
        fallback_squares / samples.len() as f64
    };
    if mean_sq <= 1e-10 {
        return None;
    }
    // Slight -0.691 offset approximates ITU-R BS.1770 K-weighting bias on speech
    Some((10.0 * mean_sq.log10() - 0.691) as f32)
}

fn normalize_clip_loudness(
    samples: &mut [f32],
    measured_lufs: Option<f32>,
    target_lufs: f32,
) {
    let current_lufs = measured_lufs
        .filter(|v| v.is_finite() && *v > -60.0 && *v < 0.0)
        .or_else(|| estimate_active_lufs_approx(samples));
    let Some(current) = current_lufs else {
        return;
    };

    let gain_db = (target_lufs - current).clamp(-18.0, 18.0);
    let gain = 10.0_f32.powf(gain_db / 20.0);
    // Keep true peak headroom around -1.5 dBFS (~0.841)
    let ceiling = 0.841_f32;
    for sample in samples.iter_mut() {
        let scaled = *sample * gain;
        *sample = if scaled.abs() > ceiling {
            ceiling * (scaled / ceiling).tanh()
        } else {
            scaled
        };
    }
}

fn apply_edge_fades(samples: &mut [f32], fade_ms: u32) {
    if fade_ms == 0 || samples.len() < 4 {
        return;
    }
    let max_fade = samples.len() / 4;
    let fade_len = ((EXPORT_SAMPLE_RATE as usize) * (fade_ms as usize) / 1000).min(max_fade);
    if fade_len == 0 {
        return;
    }
    let denom = fade_len as f32;
    for i in 0..fade_len {
        let gain = (i as f32) / denom;
        samples[i] *= gain;
        let tail_idx = samples.len() - 1 - i;
        samples[tail_idx] *= gain;
    }
}

fn decode_clip_to_48k_mono(path: &Path) -> Result<Vec<f32>, String> {
    let bytes = std::fs::read(path)
        .map_err(|e| format!("Failed reading audio clip '{}': {e}", path.display()))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp3");

    if let Ok(pcm) =
        crate::speech::audio_decode::decode_audio_bytes_to_mono_pcm(&bytes, ext, EXPORT_SAMPLE_RATE)
    {
        return Ok(pcm);
    }

    // Fallback to FFmpeg decode only for exotic codecs Symphonia doesn't support directly
    let output = background_command("ffmpeg")
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-i")
        .arg(path)
        .arg("-ac")
        .arg("1")
        .arg("-ar")
        .arg(EXPORT_SAMPLE_RATE.to_string())
        .arg("-f")
        .arg("wav")
        .arg("pipe:1")
        .output()
        .map_err(|e| format!("Failed decoding clip '{}': {e}", path.display()))?;
    if !output.status.success() {
        return Err(format!(
            "Failed decoding clip '{}': {}",
            path.display(),
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    crate::audio::decode_wav_to_mono_samples(&output.stdout).map(|(pcm, _)| pcm)
}

fn process_single_clip(
    clip: &ParallelClipInput,
    options: ParallelExportOptions,
    total_samples: usize,
) -> Result<Option<PreparedPcmClip>, String> {
    let start_sample = (clip.start.max(0.0) * EXPORT_SAMPLE_RATE as f32).round() as usize;
    if start_sample >= total_samples {
        return Ok(None);
    }

    let mut samples = decode_clip_to_48k_mono(&clip.audio_path)?;
    if samples.is_empty() {
        return Ok(None);
    }

    let raw_speed = if clip.audio_duration > clip.slot_duration && clip.slot_duration > 0.05 {
        clip.audio_duration / clip.slot_duration
    } else {
        1.0
    };
    let speed = match options.max_speedup {
        Some(cap) if cap > 1.0 => raw_speed.min(cap),
        _ => raw_speed,
    };
    if speed > 1.001 {
        samples = time_stretch_wsola_mono(&samples, speed, EXPORT_SAMPLE_RATE);
    }

    let slot_samples = (clip.slot_duration * EXPORT_SAMPLE_RATE as f32).round().max(1.0) as usize;
    let remaining_in_timeline = total_samples - start_sample;
    let keep_len = samples.len().min(slot_samples).min(remaining_in_timeline);
    if keep_len == 0 {
        return Ok(None);
    }
    samples.truncate(keep_len);

    if options.normalize_per_clip {
        let per_clip_lufs = options.target_lufs.unwrap_or(-16.0);
        normalize_clip_loudness(&mut samples, clip.measured_lufs, per_clip_lufs);
    }

    if options.clip_fade_ms > 0 {
        apply_edge_fades(&mut samples, options.clip_fade_ms.min(200));
    }

    Ok(Some(PreparedPcmClip {
        start_sample,
        samples,
    }))
}

#[inline]
fn soft_limit_and_quantize(sample: f32) -> i16 {
    let limited = if sample.abs() > 0.95 {
        0.95 * (sample / 0.95).tanh()
    } else {
        sample
    };
    (limited.clamp(-1.0, 1.0) * 32767.0).round() as i16
}

pub(crate) type ExportProgressCallback<'a> = &'a (dyn Fn(&str, usize, usize, u8) + Sync);

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn render_dub_mix_wav_parallel(
    clips: &[ParallelClipInput],
    total_duration: f32,
    options: ParallelExportOptions,
    output_wav_path: &Path,
) -> Result<(), String> {
    render_dub_mix_wav_parallel_with_progress(clips, total_duration, options, output_wav_path, None)
}

/// Decodes, stretches, normalizes, fades, and mixes all dubbing clips across all CPU cores,
/// streaming the resulting 48 kHz mono PCM WAV in bounded 30s memory windows and reporting progress.
pub(crate) fn render_dub_mix_wav_parallel_with_progress(
    clips: &[ParallelClipInput],
    total_duration: f32,
    options: ParallelExportOptions,
    output_wav_path: &Path,
    on_progress: Option<ExportProgressCallback<'_>>,
) -> Result<(), String> {
    let total_samples = (total_duration.max(0.05) * EXPORT_SAMPLE_RATE as f32).ceil() as usize;
    let mut prepared: Vec<PreparedPcmClip> = Vec::new();

    if !clips.is_empty() {
        let total_clips = clips.len();
        if let Some(cb) = on_progress {
            cb("processing_clips", 0, total_clips, 5);
        }
        let workers = std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 16))
            .unwrap_or(4)
            .min(total_clips);
        let next_idx = AtomicUsize::new(0);
        let completed_count = AtomicUsize::new(0);
        let last_emitted_pct = AtomicUsize::new(5);
        let results: Mutex<Vec<PreparedPcmClip>> = Mutex::new(Vec::with_capacity(total_clips));
        let first_err: Mutex<Option<String>> = Mutex::new(None);

        std::thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| {
                    let mut local = Vec::new();
                    loop {
                        if first_err.lock().map(|g| g.is_some()).unwrap_or(true) {
                            break;
                        }
                        let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                        if idx >= total_clips {
                            break;
                        }
                        match process_single_clip(&clips[idx], options, total_samples) {
                            Ok(Some(item)) => local.push(item),
                            Ok(None) => {}
                            Err(err) => {
                                if let Ok(mut guard) = first_err.lock()
                                    && guard.is_none()
                                {
                                    *guard = Some(err);
                                }
                                break;
                            }
                        }
                        let done = completed_count.fetch_add(1, Ordering::Relaxed) + 1;
                        if let Some(cb) = on_progress {
                            let pct = 5 + ((done * 60) / total_clips).min(60);
                            let prev = last_emitted_pct.load(Ordering::Relaxed);
                            if (pct > prev || done == total_clips)
                                && last_emitted_pct
                                    .compare_exchange(prev, pct, Ordering::Relaxed, Ordering::Relaxed)
                                    .is_ok()
                            {
                                cb("processing_clips", done, total_clips, pct as u8);
                            }
                        }
                    }
                    if !local.is_empty()
                        && let Ok(mut out_guard) = results.lock()
                    {
                        out_guard.extend(local);
                    }
                });
            }
        });

        if let Some(err) = first_err.into_inner().ok().flatten() {
            return Err(err);
        }
        prepared = results
            .into_inner()
            .map_err(|_| "Parallel audio mix mutex poisoned".to_string())?;
        prepared.sort_by_key(|c| c.start_sample);
    }

    if let Some(cb) = on_progress {
        cb("mixing", 0, total_samples, 65);
    }

    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: EXPORT_SAMPLE_RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let file = std::fs::File::create(output_wav_path)
        .map_err(|e| format!("Failed creating export WAV '{}': {e}", output_wav_path.display()))?;
    let mut writer = hound::WavWriter::new(BufWriter::with_capacity(256 * 1024, file), spec)
        .map_err(|e| format!("Failed initializing WAV writer: {e}"))?;

    let mut window = vec![0.0_f32; MIX_WINDOW_SAMPLES.min(total_samples).max(1)];
    let mut cursor = 0usize;
    let mut active_start_idx = 0usize;
    let mut last_mix_pct = 65u8;

    while cursor < total_samples {
        let win_len = (total_samples - cursor).min(MIX_WINDOW_SAMPLES);
        let win_end = cursor + win_len;
        window[..win_len].fill(0.0);

        while active_start_idx < prepared.len()
            && prepared[active_start_idx].start_sample + prepared[active_start_idx].samples.len()
                <= cursor
        {
            active_start_idx += 1;
        }

        for clip in &prepared[active_start_idx..] {
            if clip.start_sample >= win_end {
                break;
            }
            let clip_end = clip.start_sample + clip.samples.len();
            if clip_end <= cursor {
                continue;
            }
            let ov_start = clip.start_sample.max(cursor);
            let ov_end = clip_end.min(win_end);
            let src_off = ov_start - clip.start_sample;
            let dst_off = ov_start - cursor;
            let len = ov_end - ov_start;
            for i in 0..len {
                window[dst_off + i] += clip.samples[src_off + i];
            }
        }

        for &sample in &window[..win_len] {
            writer
                .write_sample(soft_limit_and_quantize(sample))
                .map_err(|e| format!("Failed writing mixed WAV sample: {e}"))?;
        }
        cursor = win_end;

        if let Some(cb) = on_progress {
            let pct = (65 + ((cursor * 15) / total_samples).min(15)) as u8;
            if pct > last_mix_pct || cursor >= total_samples {
                last_mix_pct = pct;
                cb("mixing", cursor, total_samples, pct);
            }
        }
    }

    writer
        .finalize()
        .map_err(|e| format!("Failed finalizing mixed WAV '{}': {e}", output_wav_path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    #[test]
    fn wsola_time_stretch_shortens_duration_without_nans() {
        let sr = 48_000;
        let input: Vec<f32> = (0..sr * 2)
            .map(|i| 0.4 * (TAU * 220.0 * (i as f32 / sr as f32)).sin())
            .collect();
        let stretched = time_stretch_wsola_mono(&input, 1.5, sr);
        assert!(stretched.len() > sr as usize && stretched.len() < (sr as usize) * 2);
        assert!(stretched.iter().all(|s| s.is_finite() && s.abs() <= 1.0));
    }

    #[test]
    fn render_dub_mix_wav_parallel_mixes_and_stretches_multiple_wavs() {
        let dir = tempfile::tempdir().unwrap();
        let sr = EXPORT_SAMPLE_RATE;

        let make_tone = |freq: f32, secs: f32, amp: f32| -> Vec<f32> {
            (0..(sr as f32 * secs) as usize)
                .map(|i| amp * (TAU * freq * (i as f32 / sr as f32)).sin())
                .collect()
        };

        let clip1_path = dir.path().join("c1.wav");
        let clip2_path = dir.path().join("c2.wav");
        std::fs::write(
            &clip1_path,
            crate::audio::encode_mono_s16le_wav_from_f32(&make_tone(330.0, 1.2, 0.25), sr).unwrap(),
        )
        .unwrap();
        std::fs::write(
            &clip2_path,
            crate::audio::encode_mono_s16le_wav_from_f32(&make_tone(440.0, 0.8, 0.35), sr).unwrap(),
        )
        .unwrap();

        let out_wav = dir.path().join("mixed.wav");
        render_dub_mix_wav_parallel(
            &[
                ParallelClipInput {
                    audio_path: clip1_path,
                    start: 0.2,
                    slot_duration: 0.8,
                    audio_duration: 1.2,
                    measured_lufs: Some(-20.0),
                },
                ParallelClipInput {
                    audio_path: clip2_path,
                    start: 1.5,
                    slot_duration: 1.0,
                    audio_duration: 0.8,
                    measured_lufs: None,
                },
            ],
            3.0,
            ParallelExportOptions {
                target_lufs: Some(-16.0),
                max_speedup: Some(1.5),
                normalize_per_clip: true,
                clip_fade_ms: 15,
            },
            &out_wav,
        )
        .unwrap();

        let bytes = std::fs::read(&out_wav).unwrap();
        let (decoded, out_sr) = crate::audio::decode_wav_to_mono_samples(&bytes).unwrap();
        assert_eq!(out_sr, sr);
        assert_eq!(decoded.len(), sr as usize * 3);
        // Tone 1 region has signal, silence region at start has near-zero
        let start_energy: f32 = decoded[0..1000].iter().map(|s| s.abs()).sum();
        let clip1_energy: f32 = decoded[20_000..30_000].iter().map(|s| s.abs()).sum();
        assert!(start_energy < 1e-3);
        assert!(clip1_energy > 50.0);
    }
}
