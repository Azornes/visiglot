use std::{
    error::Error,
    fs,
    path::{Path, PathBuf},
    sync::OnceLock,
};

use serde::Deserialize;

use crate::{
    audio::{
        AudioQualityMetrics, analysis::analyze_audio_quality, convert_audio_to_mp3, probe_duration,
        trim_leading_trailing_silence,
    },
    subtitles::models::SubtitleEntry,
    time_utils::parse_timestamp_seconds,
};

#[derive(Debug, Clone, Copy)]
pub(crate) enum AudioAnnotationPolicy {
    RecoverTimingOnAnalysisFailure,
    PreserveTimingOnAnalysisFailure,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AudioTimingRules {
    #[serde(default = "default_fit_tolerance_seconds")]
    pub fit_tolerance_seconds: f32,
    #[serde(default = "default_needs_speedup_multiplier")]
    pub needs_speedup_multiplier: f32,
}

fn default_fit_tolerance_seconds() -> f32 {
    0.05
}

fn default_needs_speedup_multiplier() -> f32 {
    1.5
}

impl Default for AudioTimingRules {
    fn default() -> Self {
        Self {
            fit_tolerance_seconds: default_fit_tolerance_seconds(),
            needs_speedup_multiplier: default_needs_speedup_multiplier(),
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SharedCatalogRules {
    #[serde(default)]
    audio_timing: AudioTimingRules,
}

#[derive(Debug, Default, Deserialize)]
struct SharedCatalogTiming {
    #[serde(default)]
    rules: SharedCatalogRules,
}

static TIMING_RULES: OnceLock<AudioTimingRules> = OnceLock::new();

pub(crate) fn shared_audio_timing_rules() -> &'static AudioTimingRules {
    TIMING_RULES.get_or_init(|| {
        let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../catalog.json"));
        serde_json::from_str::<SharedCatalogTiming>(raw)
            .map(|c| c.rules.audio_timing)
            .unwrap_or_default()
    })
}

pub(crate) fn postprocess_generated_entry_with_options(
    mut entry: SubtitleEntry,
    trim_silence: bool,
) -> Result<SubtitleEntry, Box<dyn Error>> {
    let source_path = entry
        .audio_file
        .as_deref()
        .map(PathBuf::from)
        .ok_or("Generated audio is missing its source path")?;
    if !source_path.is_file() {
        return Err(format!(
            "Generated audio source does not exist: {}",
            source_path.display()
        )
        .into());
    }

    if trim_silence && let Err(err) = trim_leading_trailing_silence(&source_path) {
        log::warn!(
            "[POSTPROCESS][subtitle {}][trim:skipped] error={err}",
            entry.index + 1
        );
    }

    let final_path = if source_path.extension().and_then(|value| value.to_str()) == Some("wav") {
        let file_name = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or("Generated audio source has no valid file name")?;
        let final_stem = file_name
            .split_once("__")
            .map(|(_, value)| value.trim_end_matches(".wav"))
            .unwrap_or_else(|| file_name.trim_end_matches(".wav"));
        source_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(format!("{final_stem}.mp3"))
    } else {
        source_path.clone()
    };

    if source_path != final_path {
        convert_audio_to_mp3(&source_path, &final_path)?;
        let _ = fs::remove_file(&source_path);
    }

    entry.audio_file = Some(final_path.to_string_lossy().to_string());
    annotate_audio(
        &mut entry,
        &final_path,
        AudioAnnotationPolicy::RecoverTimingOnAnalysisFailure,
    );
    entry.dub_status = Some("completed".to_string());
    entry.dub_error = None;
    Ok(entry)
}

pub(crate) fn annotate_audio(
    entry: &mut SubtitleEntry,
    audio_path: &Path,
    policy: AudioAnnotationPolicy,
) {
    match analyze_audio_quality(audio_path) {
        Ok(metrics) => annotate_audio_quality_metrics(entry, metrics),
        Err(error) => match policy {
            AudioAnnotationPolicy::RecoverTimingOnAnalysisFailure => {
                log::warn!(
                    "[QUALITY][subtitle {}][analysis:failed] error={error} fallback=duration-only",
                    entry.index + 1
                );
                match probe_duration(audio_path) {
                    Ok(duration) => {
                        clear_audio_quality(entry);
                        annotate_audio_timing_with_duration(entry, duration);
                    }
                    Err(duration_error) => {
                        log::warn!(
                            "[QUALITY][subtitle {}][duration:failed] error={duration_error}",
                            entry.index + 1
                        );
                        clear_audio_metadata(entry);
                    }
                }
            }
            AudioAnnotationPolicy::PreserveTimingOnAnalysisFailure => {
                clear_audio_quality(entry);
            }
        },
    }
}

pub(crate) fn annotate_audio_timing_with_duration(entry: &mut SubtitleEntry, audio_duration: f32) {
    entry.audio_duration = Some(audio_duration);
    entry.timing_quality = subtitle_slot_duration(entry)
        .and_then(|slot_duration| {
            timing_quality_for_duration(audio_duration, slot_duration, shared_audio_timing_rules())
        })
        .map(str::to_string);
}

fn annotate_audio_quality_metrics(entry: &mut SubtitleEntry, metrics: AudioQualityMetrics) {
    annotate_audio_timing_with_duration(entry, metrics.duration);
    entry.audio_quality = Some(metrics.quality);
    entry.audio_quality_issues = metrics.issues;
    entry.audio_peak_db = metrics.peak_db;
    entry.audio_mean_db = metrics.mean_db;
    entry.audio_silence_ratio = metrics.silence_ratio;
    entry.audio_lufs = metrics.integrated_lufs;
    entry.audio_true_peak_db = metrics.true_peak_db;
    entry.audio_snr_db = metrics.estimated_snr_db;
    entry.audio_crest_db = metrics.crest_factor_db;
    entry.audio_clipping_ratio = metrics.clipping_ratio;
    entry.audio_hf_rolloff_ratio = metrics.hf_rolloff_ratio;
}

pub(crate) fn clear_audio_quality(entry: &mut SubtitleEntry) {
    entry.audio_quality = None;
    entry.audio_quality_issues.clear();
    entry.audio_peak_db = None;
    entry.audio_mean_db = None;
    entry.audio_silence_ratio = None;
    entry.audio_lufs = None;
    entry.audio_true_peak_db = None;
    entry.audio_snr_db = None;
    entry.audio_crest_db = None;
    entry.audio_clipping_ratio = None;
    entry.audio_hf_rolloff_ratio = None;
    entry.speaker_similarity = None;
}

pub(crate) fn clear_audio_metadata(entry: &mut SubtitleEntry) {
    entry.audio_duration = None;
    entry.timing_quality = None;
    clear_audio_quality(entry);
}

pub(crate) fn subtitle_slot_duration(entry: &SubtitleEntry) -> Option<f32> {
    let start = parse_timestamp_seconds(&entry.start_time)?;
    let end = parse_timestamp_seconds(&entry.end_time)?;
    let duration = end - start;
    (duration.is_finite() && duration > 0.0).then_some(duration)
}

pub(crate) fn timing_quality_for_duration(
    audio_duration: f32,
    slot_duration: f32,
    rules: &AudioTimingRules,
) -> Option<&'static str> {
    if !audio_duration.is_finite()
        || !slot_duration.is_finite()
        || audio_duration <= 0.0
        || slot_duration <= 0.0
    {
        return None;
    }

    if audio_duration <= slot_duration + rules.fit_tolerance_seconds {
        Some("fits")
    } else if audio_duration <= slot_duration * rules.needs_speedup_multiplier {
        Some("needs-speedup")
    } else {
        Some("too-long")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_timing_quality_from_catalog_rules() {
        let rules = shared_audio_timing_rules();
        assert_eq!(timing_quality_for_duration(2.0, 2.0, rules), Some("fits"));
        assert_eq!(
            timing_quality_for_duration(2.4, 2.0, rules),
            Some("needs-speedup")
        );
        assert_eq!(
            timing_quality_for_duration(4.0, 2.0, rules),
            Some("too-long")
        );
    }

    #[test]
    fn clear_audio_quality_resets_quality_metrics() {
        let mut entry = SubtitleEntry::new(
            1,
            "00:00:00,000".to_string(),
            "00:00:02,000".to_string(),
            0,
            2000,
            "Hello".to_string(),
        );
        entry.audio_quality = Some("warning".to_string());
        entry.audio_quality_issues = vec!["clipping".to_string()];
        entry.audio_peak_db = Some(-0.5);
        entry.audio_mean_db = Some(-14.0);
        entry.audio_silence_ratio = Some(0.2);
        entry.audio_lufs = Some(-16.0);
        entry.audio_true_peak_db = Some(-0.2);

        clear_audio_quality(&mut entry);

        assert!(entry.audio_quality.is_none());
        assert!(entry.audio_quality_issues.is_empty());
        assert!(entry.audio_peak_db.is_none());
        assert!(entry.audio_mean_db.is_none());
        assert!(entry.audio_silence_ratio.is_none());
        assert!(entry.audio_lufs.is_none());
        assert!(entry.audio_true_peak_db.is_none());

        entry.audio_duration = Some(1.75);
        entry.timing_quality = Some("fits".to_string());
        entry.audio_quality = Some("ok".to_string());
        entry.audio_quality_issues = vec!["silence".to_string()];
        clear_audio_metadata(&mut entry);
        assert!(entry.audio_duration.is_none());
        assert!(entry.timing_quality.is_none());
        assert!(entry.audio_quality.is_none());
        assert!(entry.audio_quality_issues.is_empty());
    }
}
