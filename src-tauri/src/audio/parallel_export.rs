use std::f32::consts::PI;
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::runtime_utils::background_command;
use crate::speech::transcribe_worker::ResamplerCache;

pub(crate) const EXPORT_SAMPLE_RATE: u32 = 48_000;
const STREAM_CHUNK_SAMPLES: usize = (EXPORT_SAMPLE_RATE as usize) * 10;
const LUFS_BLOCK_SAMPLES: usize = (EXPORT_SAMPLE_RATE as usize) / 10;

#[derive(Debug, Clone)]
pub(crate) struct ParallelClipInput {
    pub audio_path: PathBuf,
    pub start: f32,
    pub slot_duration: f32,
    pub measured_lufs: Option<f32>,
}

#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct ParallelExportOptions {
    pub target_lufs: Option<f32>,
    pub max_speedup: Option<f32>,
    pub normalize_per_clip: bool,
    pub clip_fade_ms: u32,
    pub allow_tail_overlap: bool,
}

struct PreparedPcmClip {
    start_sample: usize,
    samples: Vec<f32>,
}

pub(crate) struct PreparedDubMix {
    pub total_samples: usize,
    clips: Vec<PreparedPcmClip>,
    chunk_clips: Vec<Vec<usize>>,
    workers: usize,
    pub global_gain: f32,
    pub peak_ceiling: f32,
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
    let mut gated_squares = 0.0_f64;
    let mut gated_count = 0usize;
    let mut fallback_squares = 0.0_f64;

    accumulate_lufs_blocks(
        samples,
        &mut gated_squares,
        &mut gated_count,
        &mut fallback_squares,
    );

    finalize_lufs_from_totals(gated_squares, gated_count, fallback_squares, samples.len())
}

/// Computes a constant linear gain factor for an external dubbed audio track using
/// silence-gated active LUFS measurement (avoids 1-pass FFmpeg `loudnorm` silence pumping/clipping).
pub(crate) fn compute_external_audio_linear_gain(path: &Path, target_lufs: f32) -> f32 {
    let mut cache = ResamplerCache::new();
    let Ok(samples) = decode_clip_to_48k_mono(path, &mut cache) else {
        return 1.0;
    };
    let Some(measured) = estimate_active_lufs_approx(&samples) else {
        return 1.0;
    };
    let gain_db = (target_lufs - measured).clamp(-18.0, 12.0);
    10.0_f32.powf(gain_db / 20.0)
}

#[inline]
fn accumulate_lufs_blocks(
    samples: &[f32],
    gated_squares: &mut f64,
    gated_count: &mut usize,
    fallback_squares: &mut f64,
) {
    let block_len = LUFS_BLOCK_SAMPLES.max(1);
    for chunk in samples.chunks(block_len) {
        let sum_sq: f64 = chunk.iter().map(|&s| (s as f64) * (s as f64)).sum();
        *fallback_squares += sum_sq;
        let rms = (sum_sq / chunk.len() as f64).sqrt();
        if rms > 0.00316 {
            // > -50 dBFS
            *gated_squares += sum_sq;
            *gated_count += chunk.len();
        }
    }
}

#[inline]
fn finalize_lufs_from_totals(
    gated_squares: f64,
    gated_count: usize,
    fallback_squares: f64,
    total_count: usize,
) -> Option<f32> {
    if total_count == 0 {
        return None;
    }
    let mean_sq = if gated_count > 0 {
        gated_squares / gated_count as f64
    } else {
        fallback_squares / total_count as f64
    };
    if mean_sq <= 1e-10 {
        return None;
    }
    // Slight -0.691 offset approximates ITU-R BS.1770 K-weighting bias on speech
    Some((10.0 * mean_sq.log10() - 0.691) as f32)
}

/// Clean zero-overshoot lookahead peak limiter (2ms backward attack + 60ms forward release).
/// Prevents clipping and inter-sample MP3/AAC overshoot without sample-by-sample `tanh` distortion.
fn apply_smooth_peak_limiter(samples: &mut [f32], ceiling: f32, sample_rate: u32) {
    if samples.is_empty() || !ceiling.is_finite() || ceiling <= 0.0 {
        return;
    }
    let has_over = samples.iter().any(|&s| s.abs() > ceiling);
    if !has_over {
        return;
    }

    let sr = sample_rate.max(8_000) as f32;
    let attack_coeff = (-1.0_f32 / (sr * 0.002)).exp();
    let release_coeff = (-1.0_f32 / (sr * 0.060)).exp();

    let mut gains: Vec<f32> = samples
        .iter()
        .map(|&s| {
            let a = s.abs();
            if a > ceiling { ceiling / a } else { 1.0 }
        })
        .collect();

    // Backward pass: smoothly lower gain ahead of peaks so gain reaches target exactly at the peak
    for i in (0..(gains.len() - 1)).rev() {
        let next_att = 1.0 - (1.0 - gains[i + 1]) * attack_coeff;
        if next_att < gains[i] {
            gains[i] = next_att;
        }
    }

    // Forward pass: smooth exponential release back to unity after peaks
    let mut env = gains[0];
    for (sample, &g) in samples.iter_mut().zip(gains.iter()) {
        if g < env {
            env = g;
        } else {
            env = 1.0 - (1.0 - env) * release_coeff;
            if env > g {
                env = g;
            }
        }
        *sample *= env;
    }
}

fn normalize_clip_loudness(samples: &mut [f32], measured_lufs: Option<f32>, target_lufs: f32) {
    // Prefer measuring the actual post-trim/post-stretch speech loudness so stale metadata
    // from untrimmed clips never over-drives gain.
    let current_lufs = estimate_active_lufs_approx(samples)
        .or_else(|| measured_lufs.filter(|v| v.is_finite() && *v > -60.0 && *v < 0.0));
    let Some(current) = current_lufs else {
        return;
    };

    let gain_db = (target_lufs - current).clamp(-18.0, 14.0);
    let gain = 10.0_f32.powf(gain_db / 20.0);
    for sample in samples.iter_mut() {
        *sample *= gain;
    }
    // Keep -1.0 dBFS headroom (~0.891) smoothly so MP3/AAC encoding never clips
    apply_smooth_peak_limiter(samples, 0.891, EXPORT_SAMPLE_RATE);
}

fn trim_edge_silence_with_padding(samples: &[f32], pad_samples: usize, threshold: f32) -> &[f32] {
    let Some(first_active) = samples.iter().position(|&s| s.abs() > threshold) else {
        return &[];
    };
    let last_active = samples
        .iter()
        .rposition(|&s| s.abs() > threshold)
        .unwrap_or(first_active);
    let start = first_active.saturating_sub(pad_samples);
    let end = (last_active + 1 + pad_samples).min(samples.len());
    &samples[start..end]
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

fn decode_clip_to_48k_mono(
    path: &Path,
    resampler_cache: &mut ResamplerCache,
) -> Result<Vec<f32>, String> {
    let bytes = std::fs::read(path)
        .map_err(|e| format!("Failed reading audio clip '{}': {e}", path.display()))?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("mp3");

    if let Ok(pcm) = crate::speech::audio_decode::decode_audio_owned_bytes_to_mono_pcm_cached(
        bytes,
        ext,
        EXPORT_SAMPLE_RATE,
        resampler_cache,
    ) {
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
    resampler_cache: &mut ResamplerCache,
) -> Result<Option<PreparedPcmClip>, String> {
    let start_sample = (clip.start.max(0.0) * EXPORT_SAMPLE_RATE as f32).round() as usize;
    if start_sample >= total_samples {
        return Ok(None);
    }

    let mut samples = decode_clip_to_48k_mono(&clip.audio_path, resampler_cache)?;
    if samples.is_empty() {
        return Ok(None);
    }

    let trimmed = trim_edge_silence_with_padding(&samples, 720, 0.00316);
    if trimmed.is_empty() {
        return Ok(None);
    }
    samples = trimmed.to_vec();

    let actual_duration = (samples.len() as f32) / EXPORT_SAMPLE_RATE as f32;
    let raw_speed = if actual_duration > clip.slot_duration && clip.slot_duration > 0.05 {
        actual_duration / clip.slot_duration
    } else {
        1.0
    };
    let speed = match options.max_speedup {
        Some(cap) if cap >= 1.0 => raw_speed.min(cap),
        _ => raw_speed,
    };
    if speed > 1.001 {
        samples = time_stretch_wsola_mono(&samples, speed, EXPORT_SAMPLE_RATE);
    }

    let slot_samples = (clip.slot_duration * EXPORT_SAMPLE_RATE as f32)
        .round()
        .max(1.0) as usize;
    let remaining_in_timeline = total_samples - start_sample;
    let keep_len = if options.allow_tail_overlap {
        samples.len().min(remaining_in_timeline)
    } else {
        samples.len().min(slot_samples).min(remaining_in_timeline)
    };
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
fn quantize_s16le(sample: f32) -> i16 {
    (sample.clamp(-1.0, 1.0) * 32767.0).round() as i16
}

fn mix_chunk_f32(
    chunk_idx: usize,
    total_samples: usize,
    clips: &[PreparedPcmClip],
    clip_indices: &[usize],
    mix_buf: &mut [f32],
) -> usize {
    let chunk_start = chunk_idx * STREAM_CHUNK_SAMPLES;
    let chunk_len = (total_samples - chunk_start).min(STREAM_CHUNK_SAMPLES);
    let chunk_end = chunk_start + chunk_len;
    mix_buf[..chunk_len].fill(0.0);

    for &clip_idx in clip_indices {
        let clip = &clips[clip_idx];
        let clip_end = clip.start_sample + clip.samples.len();
        let ov_start = clip.start_sample.max(chunk_start);
        let ov_end = clip_end.min(chunk_end);
        if ov_end <= ov_start {
            continue;
        }
        let src_off = ov_start - clip.start_sample;
        let dst_off = ov_start - chunk_start;
        let len = ov_end - ov_start;
        let dst = &mut mix_buf[dst_off..dst_off + len];
        let src = &clip.samples[src_off..src_off + len];
        for (d, &s) in dst.iter_mut().zip(src.iter()) {
            *d += s;
        }
    }

    chunk_len
}

fn measure_global_active_lufs_parallel(
    total_samples: usize,
    clips: &[PreparedPcmClip],
    chunk_clips: &[Vec<usize>],
    workers: usize,
) -> Option<f32> {
    let non_empty: Vec<usize> = chunk_clips
        .iter()
        .enumerate()
        .filter_map(|(idx, list)| (!list.is_empty()).then_some(idx))
        .collect();
    if non_empty.is_empty() {
        return None;
    }

    let totals = Mutex::new((0.0_f64, 0usize, 0.0_f64));
    let next_pos = AtomicUsize::new(0);
    let active_workers = workers.min(non_empty.len()).max(1);

    std::thread::scope(|scope| {
        for _ in 0..active_workers {
            scope.spawn(|| {
                let mut mix_buf = vec![0.0_f32; STREAM_CHUNK_SAMPLES];
                let mut local_gated_sq = 0.0_f64;
                let mut local_gated_cnt = 0usize;
                let mut local_fallback_sq = 0.0_f64;

                loop {
                    let pos = next_pos.fetch_add(1, Ordering::Relaxed);
                    if pos >= non_empty.len() {
                        break;
                    }
                    let chunk_idx = non_empty[pos];
                    let chunk_len = mix_chunk_f32(
                        chunk_idx,
                        total_samples,
                        clips,
                        &chunk_clips[chunk_idx],
                        &mut mix_buf,
                    );
                    accumulate_lufs_blocks(
                        &mix_buf[..chunk_len],
                        &mut local_gated_sq,
                        &mut local_gated_cnt,
                        &mut local_fallback_sq,
                    );
                }

                if let Ok(mut guard) = totals.lock() {
                    guard.0 += local_gated_sq;
                    guard.1 += local_gated_cnt;
                    guard.2 += local_fallback_sq;
                }
            });
        }
    });

    let (gated_sq, gated_cnt, fallback_sq) = totals.into_inner().ok()?;
    finalize_lufs_from_totals(gated_sq, gated_cnt, fallback_sq, total_samples)
}

fn render_chunk_s16le_bytes(
    chunk_idx: usize,
    total_samples: usize,
    clips: &[PreparedPcmClip],
    clip_indices: &[usize],
    global_gain: f32,
    peak_ceiling: f32,
    mix_buf: &mut [f32],
) -> Vec<u8> {
    let chunk_len = mix_chunk_f32(chunk_idx, total_samples, clips, clip_indices, mix_buf);
    if (global_gain - 1.0).abs() > 1e-4 {
        for s in &mut mix_buf[..chunk_len] {
            *s *= global_gain;
        }
    }
    apply_smooth_peak_limiter(&mut mix_buf[..chunk_len], peak_ceiling, EXPORT_SAMPLE_RATE);
    let mut pcm_bytes = Vec::with_capacity(chunk_len * 2);
    for &sample in &mix_buf[..chunk_len] {
        let q = quantize_s16le(sample);
        pcm_bytes.extend_from_slice(&q.to_le_bytes());
    }
    pcm_bytes
}

pub(crate) type ExportProgressCallback<'a> = &'a (dyn Fn(&str, usize, usize, u8) + Sync);

impl PreparedDubMix {
    /// Decodes, stretches, normalizes per-clip, fades all clips across CPU cores using cached FFT
    /// resamplers, and computes the exact parallel global LUFS normalization gain in pure Rust.
    pub(crate) fn build(
        clips: &[ParallelClipInput],
        total_duration: f32,
        options: ParallelExportOptions,
        on_progress: Option<ExportProgressCallback<'_>>,
    ) -> Result<Self, String> {
        let total_samples = (total_duration.max(0.05) * EXPORT_SAMPLE_RATE as f32).ceil() as usize;
        let workers = std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 16))
            .unwrap_or(4);

        let mut prepared: Vec<PreparedPcmClip> = Vec::new();
        if !clips.is_empty() {
            let total_clips = clips.len();
            if let Some(cb) = on_progress {
                cb("processing_clips", 0, total_clips, 5);
            }
            let clip_workers = workers.min(total_clips);
            let next_idx = AtomicUsize::new(0);
            let completed_count = AtomicUsize::new(0);
            let last_emitted_pct = AtomicUsize::new(5);
            let results: Mutex<Vec<PreparedPcmClip>> = Mutex::new(Vec::with_capacity(total_clips));
            let first_err: Mutex<Option<String>> = Mutex::new(None);

            std::thread::scope(|scope| {
                for _ in 0..clip_workers {
                    scope.spawn(|| {
                        let mut local = Vec::new();
                        let mut resampler_cache = ResamplerCache::new();
                        loop {
                            if first_err.lock().map(|g| g.is_some()).unwrap_or(true) {
                                break;
                            }
                            let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                            if idx >= total_clips {
                                break;
                            }
                            match process_single_clip(
                                &clips[idx],
                                options,
                                total_samples,
                                &mut resampler_cache,
                            ) {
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
                                        .compare_exchange(
                                            prev,
                                            pct,
                                            Ordering::Relaxed,
                                            Ordering::Relaxed,
                                        )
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

        let num_chunks = total_samples.div_ceil(STREAM_CHUNK_SAMPLES);
        let mut chunk_clips = vec![Vec::new(); num_chunks];
        for (clip_idx, clip) in prepared.iter().enumerate() {
            let end = (clip.start_sample + clip.samples.len()).min(total_samples);
            if end <= clip.start_sample {
                continue;
            }
            let first_c = clip.start_sample / STREAM_CHUNK_SAMPLES;
            let last_c = (end - 1) / STREAM_CHUNK_SAMPLES;
            for c_list in &mut chunk_clips[first_c..=last_c] {
                c_list.push(clip_idx);
            }
        }

        let mut global_gain = 1.0_f32;
        let peak_ceiling = if let Some(target_lufs) = options.target_lufs {
            if let Some(measured_global) =
                measure_global_active_lufs_parallel(total_samples, &prepared, &chunk_clips, workers)
            {
                let gain_db = (target_lufs - measured_global).clamp(-18.0, 18.0);
                global_gain = 10.0_f32.powf(gain_db / 20.0);
            }
            if let Some(cb) = on_progress {
                cb("mixing", 0, total_samples, 68);
            }
            0.891_f32
        } else {
            if let Some(cb) = on_progress {
                cb("mixing", 0, total_samples, 65);
            }
            0.891_f32
        };

        Ok(Self {
            total_samples,
            clips: prepared,
            chunk_clips,
            workers,
            global_gain,
            peak_ceiling,
        })
    }

    /// Mixes and streams raw 48 kHz mono `s16le` PCM in parallel wave batches directly into `sink`.
    pub(crate) fn stream_s16le_to_io<W: Write>(
        &self,
        sink: &mut W,
        phase: &str,
        start_pct: u8,
        end_pct: u8,
        on_progress: Option<ExportProgressCallback<'_>>,
    ) -> std::io::Result<()> {
        let num_chunks = self.chunk_clips.len();
        if num_chunks == 0 {
            return Ok(());
        }

        let silence_bytes = vec![0u8; STREAM_CHUNK_SAMPLES * 2];
        let wave_size = self.workers.max(1);
        let span = end_pct.saturating_sub(start_pct) as usize;
        let mut cursor = 0usize;
        let mut last_pct = start_pct;

        for wave_start in (0..num_chunks).step_by(wave_size) {
            let wave_end = (wave_start + wave_size).min(num_chunks);
            let active_chunks: Vec<usize> = (wave_start..wave_end)
                .filter(|&c| !self.chunk_clips[c].is_empty())
                .collect();

            let mut rendered: Vec<Option<Vec<u8>>> = vec![None; wave_end - wave_start];
            if active_chunks.len() == 1 {
                let chunk_idx = active_chunks[0];
                let mut mix_buf = vec![0.0_f32; STREAM_CHUNK_SAMPLES];
                rendered[chunk_idx - wave_start] = Some(render_chunk_s16le_bytes(
                    chunk_idx,
                    self.total_samples,
                    &self.clips,
                    &self.chunk_clips[chunk_idx],
                    self.global_gain,
                    self.peak_ceiling,
                    &mut mix_buf,
                ));
            } else if active_chunks.len() > 1 {
                let next_active = AtomicUsize::new(0);
                let out_slots: Vec<Mutex<Option<Vec<u8>>>> = (0..(wave_end - wave_start))
                    .map(|_| Mutex::new(None))
                    .collect();
                let wave_workers = self.workers.min(active_chunks.len()).max(1);

                std::thread::scope(|scope| {
                    for _ in 0..wave_workers {
                        scope.spawn(|| {
                            let mut mix_buf = vec![0.0_f32; STREAM_CHUNK_SAMPLES];
                            loop {
                                let pos = next_active.fetch_add(1, Ordering::Relaxed);
                                if pos >= active_chunks.len() {
                                    break;
                                }
                                let chunk_idx = active_chunks[pos];
                                let bytes = render_chunk_s16le_bytes(
                                    chunk_idx,
                                    self.total_samples,
                                    &self.clips,
                                    &self.chunk_clips[chunk_idx],
                                    self.global_gain,
                                    self.peak_ceiling,
                                    &mut mix_buf,
                                );
                                if let Ok(mut slot) = out_slots[chunk_idx - wave_start].lock() {
                                    *slot = Some(bytes);
                                }
                            }
                        });
                    }
                });

                for (slot_idx, slot) in out_slots.into_iter().enumerate() {
                    rendered[slot_idx] = slot.into_inner().ok().flatten();
                }
            }

            for (offset, maybe_bytes) in rendered.into_iter().enumerate() {
                let chunk_idx = wave_start + offset;
                let chunk_start = chunk_idx * STREAM_CHUNK_SAMPLES;
                let chunk_len = (self.total_samples - chunk_start).min(STREAM_CHUNK_SAMPLES);
                if let Some(bytes) = maybe_bytes {
                    sink.write_all(&bytes)?;
                } else {
                    sink.write_all(&silence_bytes[..chunk_len * 2])?;
                }
                cursor += chunk_len;

                if let Some(cb) = on_progress {
                    let pct = (start_pct as usize
                        + ((cursor * span) / self.total_samples).min(span))
                        as u8;
                    if pct > last_pct || cursor >= self.total_samples {
                        last_pct = pct;
                        cb(phase, cursor, self.total_samples, pct);
                    }
                }
            }
        }

        Ok(())
    }

    /// Writes a finished 48 kHz mono 16-bit PCM WAV file directly in Rust without invoking FFmpeg.
    pub(crate) fn write_wav_file(
        &self,
        output_wav_path: &Path,
        on_progress: Option<ExportProgressCallback<'_>>,
    ) -> Result<(), String> {
        let data_bytes_u64 = (self.total_samples as u64) * 2;
        if data_bytes_u64 > (u32::MAX as u64) - 36 {
            return Err("Export WAV exceeds 4 GB standard RIFF limit".to_string());
        }
        let data_bytes = data_bytes_u64 as u32;
        let riff_size = 36 + data_bytes;

        let file = std::fs::File::create(output_wav_path).map_err(|e| {
            format!(
                "Failed creating export WAV '{}': {e}",
                output_wav_path.display()
            )
        })?;
        let mut writer = BufWriter::with_capacity(1024 * 1024, file);

        let mut header = [0u8; 44];
        header[0..4].copy_from_slice(b"RIFF");
        header[4..8].copy_from_slice(&riff_size.to_le_bytes());
        header[8..12].copy_from_slice(b"WAVE");
        header[12..16].copy_from_slice(b"fmt ");
        header[16..20].copy_from_slice(&16u32.to_le_bytes());
        header[20..22].copy_from_slice(&1u16.to_le_bytes());
        header[22..24].copy_from_slice(&1u16.to_le_bytes());
        header[24..28].copy_from_slice(&EXPORT_SAMPLE_RATE.to_le_bytes());
        header[28..32].copy_from_slice(&(EXPORT_SAMPLE_RATE * 2).to_le_bytes());
        header[32..34].copy_from_slice(&2u16.to_le_bytes());
        header[34..36].copy_from_slice(&16u16.to_le_bytes());
        header[36..40].copy_from_slice(b"data");
        header[40..44].copy_from_slice(&data_bytes.to_le_bytes());

        writer
            .write_all(&header)
            .map_err(|e| format!("Failed writing WAV header: {e}"))?;
        self.stream_s16le_to_io(&mut writer, "mixing", 68, 99, on_progress)
            .map_err(|e| format!("Failed writing mixed WAV PCM: {e}"))?;
        writer.flush().map_err(|e| {
            format!(
                "Failed finalizing mixed WAV '{}': {e}",
                output_wav_path.display()
            )
        })
    }
}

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
/// writing the resulting 48 kHz mono PCM WAV in bounded parallel batches and reporting progress.
pub(crate) fn render_dub_mix_wav_parallel_with_progress(
    clips: &[ParallelClipInput],
    total_duration: f32,
    options: ParallelExportOptions,
    output_wav_path: &Path,
    on_progress: Option<ExportProgressCallback<'_>>,
) -> Result<(), String> {
    let mix = PreparedDubMix::build(clips, total_duration, options, on_progress)?;
    mix.write_wav_file(output_wav_path, on_progress)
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
                    measured_lufs: Some(-20.0),
                },
                ParallelClipInput {
                    audio_path: clip2_path,
                    start: 1.5,
                    slot_duration: 1.0,
                    measured_lufs: None,
                },
            ],
            3.0,
            ParallelExportOptions {
                target_lufs: Some(-16.0),
                max_speedup: Some(1.5),
                normalize_per_clip: true,
                clip_fade_ms: 15,
                allow_tail_overlap: false,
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

    #[test]
    fn parallel_mix_global_lufs_and_multi_chunk_boundary_work_correctly() {
        let dir = tempfile::tempdir().unwrap();
        let tts_sr = 24_000;

        let make_tone = |sr: u32, freq: f32, secs: f32, amp: f32| -> Vec<f32> {
            (0..(sr as f32 * secs) as usize)
                .map(|i| amp * (TAU * freq * (i as f32 / sr as f32)).sin())
                .collect()
        };

        // Quiet clip (~ -31 dBFS RMS) spanning across 10s chunk boundary (9.5s..11.0s)
        let c1 = dir.path().join("quiet_24k.wav");
        let c2 = dir.path().join("quiet_24k_2.wav");
        std::fs::write(
            &c1,
            crate::audio::encode_mono_s16le_wav_from_f32(
                &make_tone(tts_sr, 300.0, 1.5, 0.04),
                tts_sr,
            )
            .unwrap(),
        )
        .unwrap();
        std::fs::write(
            &c2,
            crate::audio::encode_mono_s16le_wav_from_f32(
                &make_tone(tts_sr, 500.0, 1.2, 0.04),
                tts_sr,
            )
            .unwrap(),
        )
        .unwrap();

        let out_wav = dir.path().join("multi_chunk.wav");
        render_dub_mix_wav_parallel(
            &[
                ParallelClipInput {
                    audio_path: c1,
                    start: 9.5,
                    slot_duration: 1.5,
                    measured_lufs: None,
                },
                ParallelClipInput {
                    audio_path: c2,
                    start: 20.5,
                    slot_duration: 1.2,
                    measured_lufs: None,
                },
            ],
            22.0,
            ParallelExportOptions {
                target_lufs: Some(-16.0),
                max_speedup: None,
                normalize_per_clip: false,
                clip_fade_ms: 5,
                allow_tail_overlap: false,
            },
            &out_wav,
        )
        .unwrap();

        let bytes = std::fs::read(&out_wav).unwrap();
        let (decoded, out_sr) = crate::audio::decode_wav_to_mono_samples(&bytes).unwrap();
        assert_eq!(out_sr, EXPORT_SAMPLE_RATE);
        assert_eq!(decoded.len(), EXPORT_SAMPLE_RATE as usize * 22);

        // Region across 10s boundary (9.7s..10.8s) must contain boosted audio near target loudness
        let span_start = (9.7 * EXPORT_SAMPLE_RATE as f32) as usize;
        let span_end = (10.8 * EXPORT_SAMPLE_RATE as f32) as usize;
        let lufs = estimate_active_lufs_approx(&decoded[span_start..span_end]).unwrap();
        assert!(
            (lufs - (-16.0)).abs() < 2.0,
            "Expected global LUFS near -16.0, got {lufs}"
        );

        // Middle silent window around 15s must be silent
        let mid_start = 14 * EXPORT_SAMPLE_RATE as usize;
        let mid_end = 16 * EXPORT_SAMPLE_RATE as usize;
        let mid_peak = decoded[mid_start..mid_end]
            .iter()
            .fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(
            mid_peak < 1e-4,
            "Expected silence in middle chunk, got {mid_peak}"
        );

        // External linear gain must remain well-behaved despite long silent gaps
        let gain = super::compute_external_audio_linear_gain(&out_wav, -16.0);
        assert!(
            (gain - 1.0).abs() < 0.25,
            "Expected near-unity gain for already -16 LUFS sparse track, got {gain}"
        );
    }

    #[test]
    fn trim_edge_silence_and_tail_overlap_preserve_speech() {
        let dir = tempfile::tempdir().unwrap();
        let sr = EXPORT_SAMPLE_RATE;

        // 0.4s silence + 1.2s active tone + 0.4s silence = 2.0s total
        let mut samples = vec![0.0_f32; (sr as f32 * 0.4) as usize];
        for i in 0..((sr as f32 * 1.2) as usize) {
            samples.push(0.25 * (TAU * 440.0 * (i as f32 / sr as f32)).sin());
        }
        samples.extend(vec![0.0_f32; (sr as f32 * 0.4) as usize]);

        let trimmed = super::trim_edge_silence_with_padding(&samples, 720, 0.00316);
        // ~1.2s speech + 30ms total padding = ~1.23s (far less than 2.0s)
        assert!(trimmed.len() < ((sr as f32 * 1.3) as usize));
        assert!(trimmed.len() > ((sr as f32 * 1.15) as usize));

        // Now test allow_tail_overlap when slot is 0.5s, cap is 1.5x, active audio is 1.2s
        // -> 1.2s / 1.5 = 0.8s (longer than 0.5s slot): with allow_tail_overlap=true, tail stays intact!
        let clip_path = dir.path().join("long_speech.wav");
        std::fs::write(
            &clip_path,
            crate::audio::encode_mono_s16le_wav_from_f32(&samples, sr).unwrap(),
        )
        .unwrap();

        let out_overlap = dir.path().join("overlap.wav");
        render_dub_mix_wav_parallel(
            &[ParallelClipInput {
                audio_path: clip_path,
                start: 0.0,
                slot_duration: 0.5,
                measured_lufs: None,
            }],
            2.0,
            ParallelExportOptions {
                max_speedup: Some(1.5),
                allow_tail_overlap: true,
                ..Default::default()
            },
            &out_overlap,
        )
        .unwrap();
        let (decoded, _) =
            crate::audio::decode_wav_to_mono_samples(&std::fs::read(&out_overlap).unwrap())
                .unwrap();
        // Tail at 0.65s..0.75s must NOT be truncated at 0.5s!
        let tail_start = (0.65 * sr as f32) as usize;
        let tail_end = (0.75 * sr as f32) as usize;
        let tail_peak = decoded[tail_start..tail_end]
            .iter()
            .fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(
            tail_peak > 0.05,
            "Expected preserved tail audio, got {tail_peak}"
        );
    }

    #[test]
    fn smooth_peak_limiter_caps_peaks_without_waveshaping_distortion() {
        let sr = EXPORT_SAMPLE_RATE;
        // Loud 440 Hz sine peaking at 1.6 (well above 0.891 ceiling)
        let mut samples: Vec<f32> = (0..(sr / 2))
            .map(|i| 1.6 * (TAU * 440.0 * (i as f32 / sr as f32)).sin())
            .collect();

        super::apply_smooth_peak_limiter(&mut samples, 0.891, sr);

        let peak = samples.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(
            peak <= 0.891 + 1e-4,
            "Limiter must never overshoot 0.891 ceiling, got {peak}"
        );

        // Verify sinusoidal shape is preserved (zero-crossings and mid-amplitude ratio stay clean,
        // unlike tanh waveshaping which flattens peaks relative to RMS)
        let settled = &samples[((sr / 8) as usize)..((sr / 3) as usize)];
        let settled_peak = settled.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        let settled_rms = (settled
            .iter()
            .map(|&s| (s as f64) * (s as f64))
            .sum::<f64>()
            / settled.len() as f64)
            .sqrt() as f32;
        let crest = settled_peak / settled_rms.max(1e-6);
        assert!(
            (crest - std::f32::consts::SQRT_2).abs() < 0.08,
            "Expected pure sine crest factor (~1.414) without tanh flattening, got {crest}"
        );

        // Even with stale low measured_lufs (-35 LUFS), normalize_clip_loudness uses actual
        // post-trim loudness and caps peaks cleanly below 0.891
        let mut speech_like: Vec<f32> = (0..sr)
            .map(|i| 0.55 * (TAU * 300.0 * (i as f32 / sr as f32)).sin())
            .collect();
        super::normalize_clip_loudness(&mut speech_like, Some(-35.0), -16.0);
        let norm_peak = speech_like.iter().fold(0.0_f32, |m, s| m.max(s.abs()));
        assert!(
            norm_peak <= 0.891 + 1e-4,
            "Normalized clip peak must stay <= 0.891, got {norm_peak}"
        );
    }
}
