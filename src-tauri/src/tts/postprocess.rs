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
    entry.audio_acoustic_score = metrics.acoustic_quality_score;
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
    entry.audio_acoustic_score = None;
    entry.speaker_similarity = None;
}

pub(crate) fn clear_audio_metadata(entry: &mut SubtitleEntry) {
    entry.audio_duration = None;
    entry.timing_quality = None;
    clear_audio_quality(entry);
}

/// Splits a command template into executable + argv tokens supporting single/double quotes,
/// without invoking a shell (prevents shell injection).
pub(crate) fn parse_isolated_vc_command(
    template: &str,
    input_path: &Path,
    output_path: &Path,
    reference_path: Option<&Path>,
) -> Result<(String, Vec<String>), String> {
    let trimmed = template.trim();
    if trimmed.is_empty() {
        return Err("VC post-conversion command template is empty.".to_string());
    }
    if !trimmed.contains("{input}") || !trimmed.contains("{output}") {
        return Err("VC command template must contain both {input} and {output} placeholders.".to_string());
    }
    let mut tokens: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    for ch in trimmed.chars() {
        match quote {
            Some(q) if ch == q => quote = None,
            Some(_) => cur.push(ch),
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if ch.is_whitespace() => {
                if !cur.is_empty() {
                    tokens.push(std::mem::take(&mut cur));
                }
            }
            None => cur.push(ch),
        }
    }
    if quote.is_some() {
        return Err("Unclosed quote in VC command template.".to_string());
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    if tokens.is_empty() {
        return Err("VC command template has no executable.".to_string());
    }
    let in_str = input_path.to_string_lossy();
    let out_str = output_path.to_string_lossy();
    let ref_str = reference_path
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();
    let replaced: Vec<String> = tokens
        .into_iter()
        .map(|t| {
            t.replace("{input}", &in_str)
                .replace("{output}", &out_str)
                .replace("{reference}", &ref_str)
        })
        .collect();
    Ok((replaced[0].clone(), replaced[1..].to_vec()))
}

/// Runs an optional, strictly isolated external Voice Conversion CLI (e.g. Applio/RVC or Seed-VC)
/// as a separate OS process — never linked into Visiglot's MIT binary.
pub(crate) fn run_isolated_vc_postprocess(
    cmd_template: &str,
    audio_path: &Path,
    reference_path: Option<&Path>,
    commercial_safe_mode: bool,
    license_ack: bool,
) -> Result<(), String> {
    if commercial_safe_mode && !license_ack {
        return Err(
            "External VC post-conversion is blocked in Commercial-Safe Mode until its license is acknowledged."
                .to_string(),
        );
    }
    let tmp_out = audio_path.with_extension("vc_tmp.wav");
    let (exe, args) = parse_isolated_vc_command(cmd_template, audio_path, &tmp_out, reference_path)?;
    let status = crate::runtime_utils::background_command(&exe)
        .args(&args)
        .output()
        .map_err(|e| format!("Failed launching isolated VC process '{exe}': {e}"))?;
    if !status.status.success() {
        let _ = std::fs::remove_file(&tmp_out);
        let stderr = String::from_utf8_lossy(&status.stderr);
        return Err(format!("Isolated VC exited with {}: {}", status.status, stderr.trim()));
    }
    let valid = std::fs::metadata(&tmp_out)
        .map(|m| m.len() > 44)
        .unwrap_or(false);
    if !valid {
        let _ = std::fs::remove_file(&tmp_out);
        return Err("Isolated VC produced no valid output audio.".to_string());
    }
    let expects_mp3 = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("mp3"));
    if expects_mp3 {
        let tmp_mp3 = audio_path.with_extension("vc_tmp.mp3");
        if let Err(err) = convert_audio_to_mp3(&tmp_out, &tmp_mp3) {
            let _ = std::fs::remove_file(&tmp_out);
            let _ = std::fs::remove_file(&tmp_mp3);
            return Err(format!("Failed encoding isolated VC audio to MP3: {err}"));
        }
        let _ = std::fs::remove_file(&tmp_out);
        if let Err(err) = std::fs::rename(&tmp_mp3, audio_path) {
            let _ = std::fs::remove_file(&tmp_mp3);
            return Err(format!("Failed replacing output with VC MP3 audio: {err}"));
        }
        return Ok(());
    }
    std::fs::rename(&tmp_out, audio_path)
        .map_err(|e| format!("Failed replacing output with VC audio: {e}"))?;
    Ok(())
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
    fn parses_isolated_vc_command_and_enforces_commercial_safe_guard() {
        let (exe, args) = parse_isolated_vc_command(
            "\"C:/Tools/rvc cli.exe\" --in {input} --out {output} --ref {reference}",
            Path::new("C:/tmp/in.wav"),
            Path::new("C:/tmp/out.wav"),
            Some(Path::new("C:/tmp/ref.wav")),
        )
        .expect("parse vc cmd");
        assert_eq!(exe, "C:/Tools/rvc cli.exe");
        assert_eq!(
            args,
            vec!["--in", "C:/tmp/in.wav", "--out", "C:/tmp/out.wav", "--ref", "C:/tmp/ref.wav"]
        );
        assert!(
            parse_isolated_vc_command("rvc --in {input}", Path::new("a"), Path::new("b"), None)
                .is_err()
        );
        assert!(
            run_isolated_vc_postprocess("rvc {input} {output}", Path::new("a.wav"), None, true, false)
                .is_err()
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
