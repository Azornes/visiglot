use std::{error::Error, fs, path::Path};

use rustfft::{FftPlanner, num_complex::Complex};

use crate::runtime_utils::background_command;
use crate::speech::audio_decode::decode_audio_owned_bytes_to_mono_pcm_cached;
use crate::speech::transcribe_worker::ResamplerCache;

use super::{AudioQualityMetrics, probe_duration};

#[derive(Debug, Clone, Default)]
pub(crate) struct SignalQualitySummary {
    pub estimated_snr_db: Option<f32>,
    pub crest_factor_db: Option<f32>,
    pub clipping_ratio: Option<f32>,
    pub dc_offset: Option<f32>,
    pub hf_rolloff_ratio: Option<f32>,
}

/// Computes pure-Rust signal-level quality indicators (SNR estimate from frame RMS percentiles,
/// crest factor, sample clipping ratio, DC offset, and high-frequency energy ratio via FFT).
/// These are deterministic DSP proxy checks complementing FFmpeg loudness and ASR verification.
pub(crate) fn compute_signal_quality_from_samples(
    samples: &[f32],
    sample_rate: u32,
) -> SignalQualitySummary {
    if samples.len() < 256 || sample_rate == 0 {
        return SignalQualitySummary::default();
    }

    let n = samples.len() as f64;
    let mut sum = 0.0_f64;
    let mut sum_sq = 0.0_f64;
    let mut peak = 0.0_f32;
    let mut clipped = 0usize;

    for &raw in samples {
        let s = if raw.is_finite() { raw } else { 0.0 };
        let a = s.abs();
        sum += s as f64;
        sum_sq += (s as f64) * (s as f64);
        if a > peak {
            peak = a;
        }
        if a >= 0.995 {
            clipped += 1;
        }
    }

    let dc_offset = (sum / n) as f32;
    let rms = (sum_sq / n).sqrt() as f32;
    let clipping_ratio = (clipped as f32) / (samples.len() as f32);
    let crest_factor_db = if rms > 1e-6 && peak > 1e-6 {
        Some(20.0 * (peak / rms).log10())
    } else {
        None
    };

    // Estimate SNR from 25 ms frame RMS distribution (15th percentile noise floor vs 90th percentile speech).
    let frame_len = ((sample_rate as usize) / 40).max(64);
    let mut frame_rms: Vec<f32> = Vec::with_capacity(samples.len() / frame_len);
    for chunk in samples.chunks_exact(frame_len) {
        let energy: f64 = chunk
            .iter()
            .map(|&x| {
                let s = if x.is_finite() { x as f64 } else { 0.0 };
                s * s
            })
            .sum();
        frame_rms.push((energy / (frame_len as f64)).sqrt() as f32);
    }
    let estimated_snr_db = if frame_rms.len() >= 6 {
        frame_rms.sort_by(|a, b| a.total_cmp(b));
        let noise_idx = ((frame_rms.len() - 1) as f32 * 0.15).round() as usize;
        let speech_idx = ((frame_rms.len() - 1) as f32 * 0.90).round() as usize;
        let noise_floor = frame_rms[noise_idx].max(1e-5);
        let speech_level = frame_rms[speech_idx].max(noise_floor);
        Some((20.0 * (speech_level / noise_floor).log10()).clamp(0.0, 90.0))
    } else {
        None
    };

    // Compute high-frequency energy ratio (4 kHz..Nyquist vs 80 Hz..Nyquist) on a centered Hann window.
    let fft_len = 2048usize;
    let hf_rolloff_ratio = if samples.len() >= fft_len && sample_rate >= 12_000 {
        let start = (samples.len() - fft_len) / 2;
        let mut buf: Vec<Complex<f32>> = (0..fft_len)
            .map(|i| {
                let t = i as f32 / (fft_len - 1) as f32;
                let w = 0.5 - 0.5 * (2.0 * std::f32::consts::PI * t).cos();
                let s = samples[start + i];
                let clean = if s.is_finite() { s } else { 0.0 };
                Complex {
                    re: clean * w,
                    im: 0.0,
                }
            })
            .collect();
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(fft_len);
        fft.process(&mut buf);

        let bin_hz = (sample_rate as f32) / (fft_len as f32);
        let nyquist_bin = fft_len / 2;
        let mut total_energy = 0.0_f64;
        let mut hf_energy = 0.0_f64;
        for (bin, c) in buf.iter().take(nyquist_bin).enumerate() {
            let hz = bin as f32 * bin_hz;
            if hz < 80.0 {
                continue;
            }
            let e = (c.re as f64) * (c.re as f64) + (c.im as f64) * (c.im as f64);
            total_energy += e;
            if hz >= 4000.0 {
                hf_energy += e;
            }
        }
        if total_energy > 1e-10 {
            Some((hf_energy / total_energy).clamp(0.0, 1.0) as f32)
        } else {
            None
        }
    } else {
        None
    };

    SignalQualitySummary {
        estimated_snr_db,
        crest_factor_db,
        clipping_ratio: Some(clipping_ratio),
        dc_offset: Some(dc_offset),
        hf_rolloff_ratio,
    }
}

/// Computes a transparent, deterministic 1.0..=5.0 acoustic quality proxy from DSP metrics
/// (SNR, clipping, DC offset, HF rolloff, crest factor, true peak, silence ratio).
/// NOTE: This is a rule-based signal proxy — not a neural MOS model like NISQA or DNSMOS.
pub(crate) fn compute_acoustic_quality_score(
    sig: &SignalQualitySummary,
    true_peak_db: Option<f32>,
    silence_ratio: Option<f32>,
) -> f32 {
    let mut score = 4.8_f32;
    if let Some(snr) = sig.estimated_snr_db {
        if snr < 10.0 {
            score -= 1.6;
        } else if snr < 18.0 {
            score -= 0.9;
        } else if snr < 26.0 {
            score -= 0.35;
        } else if snr >= 35.0 {
            score += 0.1;
        }
    }
    if let Some(clip) = sig.clipping_ratio {
        if clip >= 0.01 {
            score -= 2.0;
        } else if clip >= 0.002 {
            score -= 1.1;
        } else if clip >= 0.0005 {
            score -= 0.4;
        }
    }
    if let Some(dc) = sig.dc_offset {
        let a = dc.abs();
        if a >= 0.05 {
            score -= 0.8;
        } else if a >= 0.02 {
            score -= 0.3;
        }
    }
    if let Some(hf) = sig.hf_rolloff_ratio {
        if hf < 0.0015 {
            score -= 1.1;
        } else if hf < 0.005 {
            score -= 0.45;
        } else if hf > 0.65 {
            score -= 0.5;
        }
    }
    if let Some(crest) = sig.crest_factor_db {
        if crest < 5.0 {
            score -= 0.5;
        } else if crest > 24.0 {
            score -= 0.25;
        }
    }
    if true_peak_db.is_some_and(|tp| tp >= -0.1) {
        score -= 0.9;
    }
    if silence_ratio.is_some_and(|sr| sr >= 0.9) {
        score -= 1.5;
    } else if silence_ratio.is_some_and(|sr| sr >= 0.75) {
        score -= 0.5;
    }
    (score.clamp(1.0, 5.0) * 100.0).round() / 100.0
}

fn analyze_signal_quality_file(path: &Path) -> SignalQualitySummary {
    let Ok(bytes) = fs::read(path) else {
        return SignalQualitySummary::default();
    };
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    let mut cache = ResamplerCache::default();
    let Ok(samples) = decode_audio_owned_bytes_to_mono_pcm_cached(bytes, ext, 16_000, &mut cache)
    else {
        return SignalQualitySummary::default();
    };
    compute_signal_quality_from_samples(&samples, 16_000)
}

pub(crate) fn analyze_audio_quality(path: &Path) -> Result<AudioQualityMetrics, Box<dyn Error>> {
    let duration = probe_duration(path)?;
    if !duration.is_finite() || duration <= 0.0 {
        return Err("Audio duration is empty or invalid".into());
    }

    let output = background_command("ffmpeg")
        .arg("-hide_banner")
        .arg("-i")
        .arg(path)
        .arg("-af")
        .arg("volumedetect,silencedetect=noise=-45dB:d=0.1,ebur128=framelog=verbose:peak=true")
        .arg("-f")
        .arg("null")
        .arg("-")
        .output()?;

    if !output.status.success() {
        return Err(format!(
            "FFmpeg audio quality analysis failed: {}",
            String::from_utf8_lossy(&output.stderr)
        )
        .into());
    }

    let diagnostics = String::from_utf8_lossy(&output.stderr);
    let peak_db = parse_db_metric(&diagnostics, "max_volume:");
    let mean_db = parse_db_metric(&diagnostics, "mean_volume:");
    let silence_seconds = parse_silence_seconds(&diagnostics);
    let silence_ratio_val = (silence_seconds / duration).clamp(0.0, 1.0);
    let silence_ratio = Some(silence_ratio_val);
    let integrated_lufs = parse_lufs_metric(&diagnostics);
    let true_peak_db = parse_true_peak_metric(&diagnostics);

    let mut issues = Vec::new();
    if peak_db.is_some_and(|value| value >= -0.1) {
        issues.push("Possible clipping: peak is near 0 dBFS".to_string());
    }
    if true_peak_db.is_some_and(|value| value >= -0.1) {
        issues.push("True peak is near 0 dBFS".to_string());
    }
    if mean_db.is_some_and(|value| value <= -36.0) {
        issues.push("Very quiet average level".to_string());
    }
    if integrated_lufs.is_some_and(|value| value <= -35.0) {
        issues.push("Very quiet integrated loudness".to_string());
    }
    if integrated_lufs.is_some_and(|value| value >= -8.0) {
        issues.push("Integrated loudness is very high".to_string());
    }
    if silence_ratio_val >= 0.85 {
        issues.push("Mostly silent audio".to_string());
    }
    if peak_db.is_none() && mean_db.is_none() && integrated_lufs.is_none() {
        issues.push("Loudness metrics were unavailable".to_string());
    }

    let sig = analyze_signal_quality_file(path);
    if let Some(r) = sig.clipping_ratio
        && r >= 0.005
    {
        issues.push(format!(
            "Hard sample clipping detected ({:.2}% of samples)",
            r * 100.0
        ));
    }
    if let Some(d) = sig.dc_offset
        && d.abs() >= 0.03
    {
        issues.push(format!("Significant DC offset ({d:.3})"));
    }
    if let Some(snr) = sig.estimated_snr_db
        && snr < 12.0
        && silence_ratio_val < 0.85
    {
        issues.push(format!("Low estimated SNR ({snr:.1} dB)"));
    }
    if sig.hf_rolloff_ratio.is_some_and(|r| r < 0.002) && silence_ratio_val < 0.85 {
        issues.push("Very low high-frequency energy (possible muffled audio)".to_string());
    }

    let quality = if peak_db.is_some_and(|value| value >= -0.1)
        || true_peak_db.is_some_and(|value| value >= -0.1)
        || sig.clipping_ratio.is_some_and(|r| r >= 0.01)
        || silence_ratio_val >= 0.98
    {
        "critical"
    } else if !issues.is_empty() {
        "warning"
    } else {
        "good"
    };

    let acoustic_quality_score = Some(compute_acoustic_quality_score(
        &sig,
        true_peak_db,
        silence_ratio,
    ));

    Ok(AudioQualityMetrics {
        duration,
        peak_db,
        mean_db,
        silence_ratio,
        integrated_lufs,
        true_peak_db,
        estimated_snr_db: sig.estimated_snr_db,
        crest_factor_db: sig.crest_factor_db,
        clipping_ratio: sig.clipping_ratio,
        hf_rolloff_ratio: sig.hf_rolloff_ratio,
        acoustic_quality_score,
        quality: quality.to_string(),
        issues,
    })
}

fn parse_lufs_metric(output: &str) -> Option<f32> {
    output.lines().find_map(|line| {
        let value = line.trim().strip_prefix("I:")?.split_whitespace().next()?;
        value.parse::<f32>().ok()
    })
}

fn parse_true_peak_metric(output: &str) -> Option<f32> {
    output.lines().find_map(|line| {
        let value = line
            .trim()
            .strip_prefix("Peak:")?
            .split_whitespace()
            .next()?;
        value.parse::<f32>().ok()
    })
}

fn parse_db_metric(output: &str, marker: &str) -> Option<f32> {
    output.lines().find_map(|line| {
        let value = line.split_once(marker)?.1.split_whitespace().next()?;
        value.parse::<f32>().ok()
    })
}

fn parse_silence_seconds(output: &str) -> f32 {
    output
        .lines()
        .filter_map(|line| {
            line.split_once("silence_duration:")?
                .1
                .trim()
                .parse::<f32>()
                .ok()
        })
        .filter(|value| value.is_finite() && *value > 0.0)
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ebur128_and_volumedetect_metrics() {
        let sample = "\
[Parsed_volumedetect_0] mean_volume: -18.4 dB
[Parsed_volumedetect_0] max_volume: -1.2 dB
[Parsed_silencedetect_1] silence_duration: 0.42
[Parsed_ebur128_2] Summary:
    I:         -16.3 LUFS
    Peak:      -1.0 dBFS
";
        assert_eq!(parse_db_metric(sample, "mean_volume:"), Some(-18.4));
        assert_eq!(parse_db_metric(sample, "max_volume:"), Some(-1.2));
        assert_eq!(parse_lufs_metric(sample), Some(-16.3));
        assert_eq!(parse_true_peak_metric(sample), Some(-1.0));
        assert!((parse_silence_seconds(sample) - 0.42).abs() < 0.001);
    }

    #[test]
    fn computes_signal_quality_metrics_for_clean_and_clipped_signals() {
        let sr = 16_000u32;
        let len = sr as usize;
        let mut clean = vec![0.0f32; len];
        for (i, s) in clean.iter_mut().enumerate() {
            if i >= len / 4 && i < len * 3 / 4 {
                *s = 0.4 * (2.0 * std::f32::consts::PI * 440.0 * (i as f32) / sr as f32).sin();
            } else {
                *s = 0.0005 * (i as f32).sin();
            }
        }
        let m = compute_signal_quality_from_samples(&clean, sr);
        assert!(m.estimated_snr_db.unwrap_or(0.0) > 40.0);
        assert!(m.clipping_ratio.unwrap_or(1.0) < 0.001);
        assert!(m.dc_offset.unwrap_or(1.0).abs() < 0.01);
        assert!(m.crest_factor_db.unwrap_or(0.0) > 3.0);

        let clipped: Vec<f32> = clean.iter().map(|&x| (x * 10.0).clamp(-1.0, 1.0)).collect();
        let mc = compute_signal_quality_from_samples(&clipped, sr);
        assert!(mc.clipping_ratio.unwrap_or(0.0) > 0.2);

        let clean_score = compute_acoustic_quality_score(&m, Some(-1.5), Some(0.25));
        let clipped_score = compute_acoustic_quality_score(&mc, Some(0.0), Some(0.2));
        assert!(clean_score >= 3.5, "expected high clean score, got {clean_score}");
        assert!(clipped_score <= 2.5, "expected low clipped score, got {clipped_score}");
    }
}
