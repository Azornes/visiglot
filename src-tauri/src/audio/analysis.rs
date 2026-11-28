use std::{error::Error, path::Path};

use crate::runtime_utils::background_command;

use super::{probe_duration, AudioQualityMetrics};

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
    let silence_ratio = Some((silence_seconds / duration).clamp(0.0, 1.0));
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
    if silence_ratio.is_some_and(|value| value >= 0.85) {
        issues.push("Mostly silent audio".to_string());
    }
    if peak_db.is_none() && mean_db.is_none() && integrated_lufs.is_none() {
        issues.push("Loudness metrics were unavailable".to_string());
    }

    let quality = if peak_db.is_some_and(|value| value >= -0.1)
        || true_peak_db.is_some_and(|value| value >= -0.1)
        || silence_ratio.is_some_and(|value| value >= 0.98)
    {
        "critical"
    } else if !issues.is_empty() {
        "warning"
    } else {
        "good"
    };

    Ok(AudioQualityMetrics {
        duration,
        peak_db,
        mean_db,
        silence_ratio,
        integrated_lufs,
        true_peak_db,
        quality: quality.to_string(),
        issues,
    })
}

fn parse_lufs_metric(output: &str) -> Option<f32> {
    output.lines().find_map(|line| {
        let value = line
            .trim()
            .strip_prefix("I:")?
            .trim()
            .split_whitespace()
            .next()?;
        value.parse::<f32>().ok()
    })
}

fn parse_true_peak_metric(output: &str) -> Option<f32> {
    output.lines().find_map(|line| {
        let value = line
            .trim()
            .strip_prefix("Peak:")?
            .trim()
            .split_whitespace()
            .next()?;
        value.parse::<f32>().ok()
    })
}

fn parse_db_metric(output: &str, marker: &str) -> Option<f32> {
    output.lines().find_map(|line| {
        let value = line
            .split_once(marker)?
            .1
            .trim()
            .split_whitespace()
            .next()?;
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
}
